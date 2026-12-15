import { Component, inject, computed, signal, afterNextRender } from "@angular/core";
import { RouterLink, RouterLinkActive } from "@angular/router";
import { MatButton, MatIconButton } from "@angular/material/button";
import { MatDivider } from "@angular/material/divider";
import { MatMenuTrigger, MatMenu, MatMenuItem } from "@angular/material/menu";
import { MatDialog } from "@angular/material/dialog";
import { timer } from "rxjs";
import { Device } from "@capacitor/device";
import { App } from "@capacitor/app";
import { encode } from "base64-arraybuffer";
import { Store } from "@ngxs/store";
import { MailComposer } from "@capawesome/capacitor-mail-composer"
import { BatteryOptimization } from "@capawesome-team/capacitor-android-battery-optimization";

import { ResourcesService } from "../../services/resources.service";
import { AuthorizationService } from "../../services/authorization.service";
import { RunningContextService } from "../../services/running-context.service";
import { LoggingService } from "../../services/logging.service";
import { ToastService } from "../../services/toast.service";
import { FileService } from "../../services/file.service";
import { LayersService } from "../../services/layers.service";
import { HashService } from "../../services/hash.service";
import { PurchaseService } from "../../services/purchase.service";
import { TermsOfServiceDialogComponent } from "../dialogs/terms-of-service-dialog.component";
import { LanguageDialogComponent } from "../dialogs/language-dialog.component";
import { SendReportDialogComponent } from "../dialogs/send-report-dialog.component";
import { AnalyticsDirective } from "../../directives/analytics.directive";
import { SetAgreeToTermsAction } from "../../reducers/user.reducer";
import type { UserInfo, ApplicationState } from "../../models";

@Component({
    selector: "main-menu",
    templateUrl: "./main-menu.component.html",
    imports: [MatButton, MatIconButton, MatDivider, AnalyticsDirective, MatMenuTrigger, MatMenu, MatMenuItem, RouterLink, RouterLinkActive]
})
export class MainMenuComponent {

    public readonly resources = inject(ResourcesService);

    private readonly authorizationService = inject(AuthorizationService);
    private readonly dialog = inject(MatDialog);
    private readonly runningContextService = inject(RunningContextService);
    private readonly toastService = inject(ToastService);
    private readonly fileService = inject(FileService);
    private readonly layersService = inject(LayersService);
    private readonly loggingService = inject(LoggingService);
    private readonly hashService = inject(HashService);
    private readonly purchaseService = inject(PurchaseService);
    private readonly store = inject(Store);

    public userInfo = this.store.selectSignal((state: ApplicationState) => state.userState.userInfo);
    private readonly isSubscribed = this.store.selectSignal((state: ApplicationState) => state.offlineState.isSubscribed);

    public readonly isLoggedIn = computed(() => this.userInfo() != null);

    /**
     * Whether the signed in user is known yet. The content routes are prerendered at build time,
     * where there is never a user, so the prerendered html must not claim the visitor is signed out -
     * otherwise a signed in visitor stares at a "sign in" button until the persisted state is read
     * out of indexeddb. This stays false through hydration so the client's first render still matches
     * the prerendered markup, and flips right after it.
     */
    public readonly isUserKnown = signal(false);

    constructor() {
        afterNextRender(() => this.isUserKnown.set(true));
        if (this.runningContextService.isCapacitor) {
            App.getInfo().then((info) => {
                this.loggingService.info(`App version: ${info.version}`);
            });
        }
    }

    public isApp() {
        return this.runningContextService.isCapacitor;
    }

    public isIFrame() {
        return this.runningContextService.isIFrame;
    }

    public login() {
        if (!this.store.selectSnapshot((s: ApplicationState) => s.userState).agreedToTheTermsOfService) {
            const component = this.dialog.open(TermsOfServiceDialogComponent, { width: "480px" });
            component.afterClosed().subscribe((results: string) => {
                if (results === "true") {
                    this.store.dispatch(new SetAgreeToTermsAction(true));
                }
            });
        } else {
            this.authorizationService.login().then(() => { }, (ex) => {
                this.toastService.warning(this.resources.unableToLogin);
                this.loggingService.error(`[Main Menu] Unable to login: ${ex.message}`);
            });
        }
    }

    public logout() {
        this.toastService.confirm({
            message: this.resources.areYouSure,
            type: "YesNo",
            confirmAction: () => this.authorizationService.logout()
        });
    }

    public async reportAnIssue() {
        this.toastService.info(this.resources.preparingDataForIssueReport);
        const baseLayer = this.layersService.selectedBaseLayer();
        this.loggingService.info("--- Reporting an issue ---");
        const subscription = timer(8000, 8000).subscribe(() => {
            this.toastService.info(this.resources.notYet);
        });
        const generalLogs = await this.loggingService.getLog("general");
        const userInfo = this.userInfo() || {
            displayName: "non-registered user",
            id: "----"
        } as UserInfo;
        let infoString = [
            `User ID: ${userInfo.id}`,
            `Username: ${userInfo.displayName}`,
            `Map Location: ${this.hashService.getMapAddress()}`,
            `Baselayer: ${baseLayer.key}, ${baseLayer.address}`,
            `Visible overlays: ${JSON.stringify(this.layersService.allOverlays().filter(o => this.layersService.isOverlayVisible(o)))}`,
            ""
        ].join("\n");
        const subject = "Issue reported by " + userInfo.displayName;
        try {
            if (!this.runningContextService.isCapacitor) {

                const { default: Bowser } = await import("bowser");
                const browserInfo = Bowser.parse(navigator.userAgent);
                infoString += [
                    `Browser: ${browserInfo.browser.name} ${browserInfo.browser.version}`,
                    `OS: ${browserInfo.os.name} ${browserInfo.os.version}`,
                    ""
                ].join("\n");
                await this.fileService.saveLogToZipFile(`support-${userInfo.id}.zip`, infoString + "\n" + generalLogs);
                SendReportDialogComponent.openDialog(this.dialog, subject);
                return;
            }
            if (!(await MailComposer.canComposeMail()).canCompose) {
                this.toastService.warning(this.resources.misconfiguredMailApp);
                return;
            }
            const info = await Device.getInfo();
            const downloadedAreas = this.store.selectSnapshot((s: ApplicationState) => s.inMemoryState.downloadedAreas);
            const offlineState = this.store.selectSnapshot((s: ApplicationState) => s.offlineState);
            infoString += [
                `Manufacture: ${info.manufacturer}`,
                `Model: ${info.model}`,
                `Platform: ${info.platform}`,
                `OS version: ${info.osVersion}`,
                `App version: ${(await App.getInfo()).version}`,
                `Subscription: ${offlineState.isSubscribed} (${offlineState.subscriptionStatus})`,
                `Downloaded Areas: ${Object.values(downloadedAreas).map(a => a.area.properties.name).join(", ")}`
            ].join("\n");
            if (!this.runningContextService.isIos) {
                const { enabled } = await BatteryOptimization.isBatteryOptimizationEnabled();
                infoString += `\nBattery Optimization Enabled: ${enabled}`;
            }
            // The log goes over as a file - inline it takes the saved plugin call over android's
            // binder limit and crashes the app when the mail app opens. The info is small enough.
            const generalLogFileUri = await this.fileService.storeFileToCache("log.txt", generalLogs, false);
            const gpsLogFileUri = await this.fileService.storeFileToCache("gps-log.txt", await this.loggingService.getLog("gps"), false);
            const infoBase64 = encode(await new Response(infoString).arrayBuffer());
            this.toastService.info(this.resources.pleaseFillReport);

            MailComposer.composeMail({
                to: ["support@mapeak.com"],
                subject: subject,
                body: this.resources.reportAnIssueInstructions,
                attachments: [{
                    path: generalLogFileUri
                }, {
                    path: gpsLogFileUri
                }, {
                    name: `info-${userInfo.id}.txt`,
                    data: infoBase64
                }]
            });
        } catch (ex) {
            alert("Ooopppss... Any chance you can take a screenshot and send it to support@mapeak.com?" +
                `\nSend issue failed: ${ex.toString()}`);
        } finally {
            subscription.unsubscribe();
        }
    }

    public openLanguage() {
        LanguageDialogComponent.openDialog(this.dialog);
    }

    public isOfflineDownloadAvailable() {
        return this.runningContextService.isCapacitor && this.isSubscribed();
    }

    public isPurchaseAvailable() {
        return this.purchaseService.isPurchaseAvailable();
    }

    public isRenewAvailable() {
        return this.purchaseService.isRenewAvailable();
    }

    public orderOfflineMaps() {
        const userInfo = this.store.selectSnapshot((s: ApplicationState) => s.userState).userInfo;
        if (userInfo == null || !userInfo.id) {
            this.toastService.warning(this.resources.loginRequired);
            return;
        }
        this.purchaseService.showPaywall();
    }
}
