import { ErrorHandler, inject, Service } from "@angular/core";
import { Meta } from "@angular/platform-browser";
import { MatDialog } from "@angular/material/dialog";
import { Store } from "@ngxs/store";

import { Urls } from "../urls";
import { UseAppDialogComponent } from "../components/dialogs/use-app-dialog.component";
import { FacebookWarningDialogComponent } from "../components/dialogs/facebook-warning-dialog.component";
import { IntroDialogComponent } from "../components/dialogs/intro-dialog.component";
import { PrivacyDialogComponent } from "../components/dialogs/privacy-dialog.component";
import { LoggingService } from "./logging.service";
import { ScreenService } from "./screen.service";
import { ThemeService } from "./theme.service";
import { DatabaseService } from "./database.service";
import { ApplicationExitService } from "./application-exit.service";
import { OpenWithService } from "./open-with.service";
import { PurchaseService } from "./purchase.service";
import { RunningContextService } from "./running-context.service";
import { DragAndDropService } from "./drag-and-drop.service";
import { PoiService } from "./poi.service";
import { RecordedRouteService } from "./recorded-route.service";
import { DeviceOrientationService } from "./device-orientation.service";
import { TracesService } from "./traces.service";
import { OfflineFilesDownloadService } from "./offline-files-download.service";
import { ResourcesService } from "./resources.service";
import { ShareUrlsService } from "./share-urls.service";
import { GeoLocationService } from "./geo-location.service";
import { ApplicationUpdateService } from "./application-update.service";
import { LocationService } from "./location.service";
import { HashService } from "./hash.service";
import { AnalyticsService } from "./analytics.service";
import { SelectedRouteService } from "./selected-route.service";
import { CarService } from "./car.service";
import { AuthorizationService } from "./authorization.service";
import type { ApplicationState } from "../models";

@Service()
export class ApplicationInitializeService {

    private readonly dialog = inject(MatDialog);
    private readonly meta = inject(Meta);
    private readonly errorHandler = inject(ErrorHandler);
    private readonly resources = inject(ResourcesService);
    private readonly loggingService = inject(LoggingService);
    private readonly screenService = inject(ScreenService);
    private readonly themeService = inject(ThemeService);
    private readonly databaseService = inject(DatabaseService);
    private readonly applicationExitService = inject(ApplicationExitService);
    private readonly openWithService = inject(OpenWithService);
    private readonly purchaseService = inject(PurchaseService);
    private readonly runningContextService = inject(RunningContextService);
    private readonly dragAndDropService = inject(DragAndDropService);
    private readonly poiService = inject(PoiService);
    private readonly deviceOrientationService = inject(DeviceOrientationService);
    private readonly recordedRouteService = inject(RecordedRouteService);
    private readonly tracesService = inject(TracesService);
    private readonly shareUrlsService = inject(ShareUrlsService);
    private readonly offlineFilesDownloadService = inject(OfflineFilesDownloadService);
    private readonly geoLocationService = inject(GeoLocationService);
    private readonly applicationUpdateService = inject(ApplicationUpdateService);
    private readonly locationService = inject(LocationService);
    private readonly hashService = inject(HashService);
    private readonly analyticsService = inject(AnalyticsService);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly carService = inject(CarService);
    private readonly authorizationService = inject(AuthorizationService);
    private readonly store = inject(Store);

    /**
     * Opens the dialogs the user is due, one after the other.
     * The use app and privacy dialogs are both anchored to the bottom of the screen without a
     * backdrop, so opening them together would leave one covering the other.
     */
    private openStartupDialog() {
        if (typeof window === "undefined" || this.runningContextService.isIFrame) {
            return;
        }
        const isShowOnboarding = this.store.selectSnapshot((s: ApplicationState) => s.configuration).isShowOnboarding;
        if (this.runningContextService.isCapacitor) {
            if (isShowOnboarding) {
                IntroDialogComponent.openDialog(this.dialog, this.runningContextService);
            }
            return;
        }
        if (isShowOnboarding) {
            PrivacyDialogComponent.openDialog(this.dialog, this.runningContextService, this.resources)
                .afterClosed().subscribe(() => this.openUseAppDialog());
        } else {
            this.openUseAppDialog();
        }
    }

    /**
     * Points Safari's app banner, declared in index.html, at the page that was opened, so that its "Open" button opens
     * the app on that page and not on its home screen.
     */
    private setAppBannerArgument() {
        if (typeof window === "undefined" || this.runningContextService.isCapacitor) {
            return;
        }
        this.meta.updateTag({ name: "apple-itunes-app", content: `app-id=${Urls.IOS_APP_ID}, app-argument=${window.location.href}` });
    }

    private openUseAppDialog() {
        if (!this.runningContextService.isMobile) {
            return;
        }
        if (this.runningContextService.isFacebook) {
            FacebookWarningDialogComponent.openDialog(this.dialog);
        } else {
            UseAppDialogComponent.openDialog(this.dialog);
        }
    }

    /**
     * Angular's error handler only sees errors it is given, and running zoneless means a rejected
     * promise - an async event handler that threw, mainly - isn't one of them, so such a failure
     * would only reach the browser's console and never the log we ask users to send us.
     */
    private logUnhandledRejections() {
        if (typeof window === "undefined") {
            return;
        }
        window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
            this.errorHandler.handleError(event.reason);
        });
    }

    public async initialize() {
        this.setAppBannerArgument();
        try {
            const timeToBootstrap = Math.round(performance.now());
            await this.loggingService.initialize();
            this.logUnhandledRejections();
            this.loggingService.info("---------------------------------------");
            this.loggingService.info(`Starting Mapeak Application Initialization, ${timeToBootstrap} ms after the page started loading`);
            await this.databaseService.initialize();
            this.analyticsService.initialize();
            this.screenService.initialize();
            this.themeService.initialize();
            await this.resources.initialize();
            this.applicationExitService.initialize();
            this.openWithService.initialize();
            await this.purchaseService.initialize();
            this.geoLocationService.initialize();
            this.hashService.initialize();
            this.dragAndDropService.initialize();
            this.carService.initialize();
            this.authorizationService.initialize();
            this.openStartupDialog();
            this.selectedRouteService.initialize();
            this.poiService.initialize(); // do not wait for it to complete
            await this.recordedRouteService.initialize();
            this.deviceOrientationService.initialize();
            this.tracesService.initialize(); // no need to wait for it to complete
            this.shareUrlsService.initialize(); // no need to wait for it to complete
            this.offlineFilesDownloadService.initialize(); // no need to wait for it to complete
            this.locationService.initialize();
            this.applicationUpdateService.initialize(); // no need to wait for it to complete
            this.loggingService.info(`Finished Mapeak Application Initialization, ${Math.round(performance.now())} ms after the page started loading`);
        } catch (ex) {
            if (this.runningContextService.isIFrame) {
                return;
            }
            console.error("[Init Error]", ex);
            if (typeof alert === "undefined") {
                return;
            }
            if ((ex as Error).message.indexOf("A mutation operation was attempted on a database that did not allow mutations") !== -1) {
                alert("Sorry, this site does not support running FireFox in private mode...");
            } else {
                alert("Ooopppss... We have encountered an unexpected failure. Please try again.\n" +
                    "If that does not help, please take a screenshot and send it to support@mapeak.com\n" +
                    `Init failed: ${(ex as Error).message}`);
            }
            this.loggingService.error(`Failed Mapeak Application Initialization: ${(ex as Error).message}`);
        }
    }
}
