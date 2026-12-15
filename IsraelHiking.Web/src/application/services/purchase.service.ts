import { computed, inject, Service } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { Store } from "@ngxs/store";
import { firstValueFrom, timeout } from "rxjs";
import { PAYWALL_RESULT, Purchases, type PurchasesEntitlementInfo } from "@revenuecat/purchases-capacitor";
import { RevenueCatUI } from "@revenuecat/purchases-capacitor-ui";

import { RunningContextService } from "./running-context.service";
import { LoggingService } from "./logging.service";
import { SetDeviceSubscriptionStatusAction, SetOfflineSubscribedAction, SetServerSubscriptionStatusAction } from "../reducers/offline.reducer";
import { IncrementAppLaunchesSinceLastPaywallShown, SetLastPaywallShownDate } from "../reducers/paywall.reducer";
import { Urls } from "../urls";
import type { ApplicationState } from "../models";

const OFFLINE_MAPS_SUBSCRIPTION = "offline_map";
const NOT_CHECKED = "not checked";
const NEVER_HAD = "never had";

@Service()
export class PurchaseService {

    private readonly runningContextService = inject(RunningContextService);
    private readonly loggingService = inject(LoggingService);
    private readonly httpClient = inject(HttpClient);
    private readonly store = inject(Store);

    private readonly isSubscribed = this.store.selectSignal((s: ApplicationState) => s.offlineState.isSubscribed);
    private readonly downloadedAreas = this.store.selectSignal((s: ApplicationState) => s.inMemoryState.downloadedAreas);
    /** Whether there are any offline files on the device, i.e. whether this user ever downloaded an area */
    private readonly hasDownloadedAreas = computed(() => Object.keys(this.downloadedAreas()).length > 0);

    /** The subscription can be bought by a user that has no offline files, and renewed by one that has */
    public readonly isPurchaseAvailable = computed(() =>
        this.runningContextService.isCapacitor && !this.isSubscribed() && !this.hasDownloadedAreas());

    /** @see isPurchaseAvailable */
    public readonly isRenewAvailable = computed(() =>
        this.runningContextService.isCapacitor && !this.isSubscribed() && this.hasDownloadedAreas());

    /**
     * A subscription is bought in the app store, but it belongs to the user and not to the device, so the
     * browser asks the server about it too - the layers that come with the subscription are shown there
     * as well. Only the parts that talk to the store itself are limited to the app.
     */
    public async initialize() {
        if (this.runningContextService.isCapacitor) {
            this.store.dispatch(new IncrementAppLaunchesSinceLastPaywallShown());
        }
        this.store.select((state: ApplicationState) => state.userState.userInfo).subscribe(async (userInfo) => {
            if (userInfo == null) {
                this.store.dispatch([
                    new SetOfflineSubscribedAction(false),
                    new SetDeviceSubscriptionStatusAction(NOT_CHECKED),
                    new SetServerSubscriptionStatusAction(NOT_CHECKED)
                ]);
                return;
            }
            this.loggingService.info("[Store] Logged in: " + userInfo.id);
            if (this.runningContextService.isCapacitor) {
                await this.initializeStoreConnection(userInfo.id);
            }

            await this.checkSubscription();

            if (this.shouldShowPaywall()) {
                this.showPaywall();
            }
        });
        if (!this.runningContextService.isCapacitor) {
            return;
        }
        this.store.select((state: ApplicationState) => state.configuration.language.code).subscribe(async (languageCode) => {
            if ((await Purchases.isConfigured()).isConfigured) {
                await Purchases.overridePreferredUILocale({ locale: languageCode });
            }
        });
    }

    /**
     * The status for an issue report, from the last checks that were made, without making new ones. It is the more
     * conclusive of the two - the device's one wins a tie since it has the expiration date, and "never had" comes
     * last since it is only true when both checks have found nothing.
     */
    public getSubscriptionStatus(): string {
        if (this.store.selectSnapshot((s: ApplicationState) => s.userState.userInfo) == null) {
            return "not logged in";
        }
        const offlineState = this.store.selectSnapshot((s: ApplicationState) => s.offlineState);
        return ["active", "expired", "failed", NOT_CHECKED]
            .flatMap(prefix => [offlineState.deviceSubscriptionStatus, offlineState.serverSubscriptionStatus].filter(status => status.startsWith(prefix)))[0] ?? NEVER_HAD;
    }

    public getEntitlementStatus(entitlement: PurchasesEntitlementInfo | undefined): string {
        if (entitlement == null) {
            return NEVER_HAD;
        }
        const expirationDate = entitlement.expirationDate?.split("T")[0];
        if (entitlement.isActive) {
            return expirationDate ? `active (until ${expirationDate})` : "active (no expiry)";
        }
        return `expired ${expirationDate}`;
    }

    private async checkSubscription(): Promise<void> {
        try {
            const subscribed = await firstValueFrom(this.httpClient.get<boolean>(Urls.subscribed).pipe(timeout(5000)));
            this.loggingService.info(`[Store] Product is ${subscribed ? "valid" : "expired"} from server`);
            this.store.dispatch(new SetOfflineSubscribedAction(subscribed));
            this.store.dispatch(new SetServerSubscriptionStatusAction(subscribed ? "active (unknown expiry)" : NEVER_HAD));
        } catch (error) {
            if (this.store.selectSnapshot((s: ApplicationState) => s.offlineState.serverSubscriptionStatus) === NOT_CHECKED) {
                this.store.dispatch(new SetServerSubscriptionStatusAction(`failed (${(error as Error).message})`));
            }
            this.loggingService.info("[Store] Unable to check expiration from server, keeping current state");
        }
    }

    private async checkAndUpdateOfflineAvailability() {
        try {
            const customerInfo = await Purchases.getCustomerInfo();
            this.store.dispatch(new SetDeviceSubscriptionStatusAction(this.getEntitlementStatus(customerInfo.customerInfo.entitlements.all[OFFLINE_MAPS_SUBSCRIPTION])));
            if (customerInfo.customerInfo.entitlements.active[OFFLINE_MAPS_SUBSCRIPTION]?.isActive) {
                this.loggingService.info("[Store] Product owned! Last modified: " + customerInfo.customerInfo.entitlements.active[OFFLINE_MAPS_SUBSCRIPTION]?.latestPurchaseDate);
                this.store.dispatch(new SetOfflineSubscribedAction(true));
            }
        } catch (error) {
            if (this.store.selectSnapshot((s: ApplicationState) => s.offlineState.deviceSubscriptionStatus) === NOT_CHECKED) {
                this.store.dispatch(new SetDeviceSubscriptionStatusAction(`failed (${(error as Error).message})`));
            }
            this.loggingService.error("[Store] Failed to get the customer info: " + (error as Error).message);
        }
    }

    private async initializeStoreConnection(userId: string) {
        try {
            const apiKey = this.runningContextService.isIos ? "appl_OKCoIjEkNVfloKjpNfNaAdgGOwO" : "goog_NEtHVocOwpDpmIcHEETTdUdrtpd";
            const isConfigured = (await Purchases.isConfigured()).isConfigured;
            if (!isConfigured && userId) {
                const languageCode = this.store.selectSnapshot((s: ApplicationState) => s.configuration.language.code);
                await Purchases.configure({
                    apiKey,
                    appUserID: `${userId}`,
                    preferredUILocaleOverride: languageCode
                });
            } else if (isConfigured) {
                await Purchases.logIn({ appUserID: `${userId}` });
            }
            this.checkAndUpdateOfflineAvailability();
        } catch (error) {
            if (this.store.selectSnapshot((s: ApplicationState) => s.offlineState.deviceSubscriptionStatus) === NOT_CHECKED) {
                this.store.dispatch(new SetDeviceSubscriptionStatusAction(`failed (${(error as Error).message})`));
            }
            this.loggingService.error("[Store] Failed to initialize purchases connection: " + (error as Error).message);
        }
    }

    public async showPaywall() {
        this.loggingService.info("[Store] Presenting paywall");
        this.store.dispatch(new SetLastPaywallShownDate(new Date()));
        const { result } = await RevenueCatUI.presentPaywall();
        this.loggingService.info("[Store] Paywall result: " + result);
        if (result === PAYWALL_RESULT.PURCHASED) {
            await this.checkAndUpdateOfflineAvailability();
        } else if (result === PAYWALL_RESULT.RESTORED) {
            await Purchases.syncPurchases();
            await this.checkAndUpdateOfflineAvailability();
        }
    }

    private shouldShowPaywall(): boolean {
        const paywallState = this.store.selectSnapshot((s: ApplicationState) => s.paywallState);
        const offlineState = this.store.selectSnapshot((s: ApplicationState) => s.offlineState);
        if (!this.runningContextService.isCapacitor) {
            return false;
        }

        if (this.store.selectSnapshot((s: ApplicationState) => s.userState.userInfo) == null) {
            return false;
        }

        if (this.store.selectSnapshot((s: ApplicationState) => s.offlineState.isSubscribed)) {
            return false;
        }

        if (paywallState.lastPaywallShownDate == null) {
            return true;
        }

        const daysSinceLastPaywallShown = (new Date().getTime() - new Date(paywallState.lastPaywallShownDate).getTime()) / (1000 * 60 * 60 * 24);

        if (daysSinceLastPaywallShown > 14) {
            return true;
        }

        if (daysSinceLastPaywallShown > 7 && paywallState.appLaunchesSinceLastPaywallShown > 7) {
            return true;
        }

        if (new Date(offlineState.lastOfflineDetectedDate) > new Date(paywallState.lastPaywallShownDate)) {
            return true;
        }

        return false;
    }
}
