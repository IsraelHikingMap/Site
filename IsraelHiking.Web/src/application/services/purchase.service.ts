import { computed, inject, Service } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { Store } from "@ngxs/store";
import { firstValueFrom, timeout } from "rxjs";
import { PAYWALL_RESULT, Purchases } from "@revenuecat/purchases-capacitor";
import { RevenueCatUI } from "@revenuecat/purchases-capacitor-ui";

import { RunningContextService } from "./running-context.service";
import { LoggingService } from "./logging.service";
import { ToastService } from "./toast.service";
import { ResourcesService } from "./resources.service";
import { SetOfflineSubscribedAction } from "../reducers/offline.reducer";
import { IncrementAppLaunchesSinceLastPaywallShown, SetLastPaywallShownDate } from "../reducers/paywall.reducer";
import { Urls } from "../urls";
import type { ApplicationState } from "../models";

const OFFLINE_MAPS_SUBSCRIPTION = "offline_map";
/** Sherlock's form, which calls api/files/subscribe to grant a month once a submission passes review */
const SHERLOCK_FORM_URL = "https://portal.gotsherlock.com/submit?form_id=2848b785-cf7d-4be0-9d38-c4125159046c&user_id=";

@Service()
export class PurchaseService {

    private readonly runningContextService = inject(RunningContextService);
    private readonly loggingService = inject(LoggingService);
    private readonly toastService = inject(ToastService);
    private readonly resources = inject(ResourcesService);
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
                this.store.dispatch(new SetOfflineSubscribedAction(false));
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
     * The status for an issue report, which says why `isSubscribed` is what it is. Offline it is the answer that the
     * app store cached on the device.
     */
    public async getSubscriptionStatus(): Promise<string> {
        try {
            const entitlement = (await Purchases.getCustomerInfo()).customerInfo.entitlements.all[OFFLINE_MAPS_SUBSCRIPTION];
            if (entitlement == null) {
                return "never had";
            }
            const expirationDate = entitlement.expirationDate?.split("T")[0];
            if (entitlement.isActive) {
                return expirationDate ? `active (until ${expirationDate})` : "active (no expiry)";
            }
            return `expired ${expirationDate}`;
        } catch (error) {
            return `failed (${(error as Error).message})`;
        }
    }

    private async checkSubscription(): Promise<void> {
        try {
            const subscribed = await firstValueFrom(this.httpClient.get<boolean>(Urls.subscribed).pipe(timeout(5000)));
            this.loggingService.info(`[Store] Product is ${subscribed ? "valid" : "expired"} from server`);
            this.store.dispatch(new SetOfflineSubscribedAction(subscribed));
        } catch {
            this.loggingService.info("[Store] Unable to check expiration from server, keeping current state");
        }
    }

    private async checkAndUpdateOfflineAvailability() {
        const customerInfo = await Purchases.getCustomerInfo();
        const entitlement = customerInfo.customerInfo.entitlements.active[OFFLINE_MAPS_SUBSCRIPTION];
        if (entitlement?.isActive) {
            this.loggingService.info("[Store] Product owned! Last modified: " + entitlement.latestPurchaseDate);
            this.store.dispatch(new SetOfflineSubscribedAction(true));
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
        } else if (result === PAYWALL_RESULT.CANCELLED) {
            this.offerSherlockForm();
        }
    }

    /** A user that did not buy is offered a free month for posting about mapeak on social media, which Sherlock's form reviews */
    private offerSherlockForm() {
        this.toastService.confirm({
            type: "YesNo",
            message: this.resources.freeMonthForSocialPost,
            confirmAction: () => this.openSherlockForm()
        });
    }

    public openSherlockForm() {
        const userInfo = this.store.selectSnapshot((s: ApplicationState) => s.userState.userInfo);
        this.loggingService.info("[Store] Opening Sherlock's form");
        window.open(SHERLOCK_FORM_URL + encodeURIComponent(userInfo.id));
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
