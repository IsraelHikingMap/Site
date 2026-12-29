import { computed, inject, Service } from "@angular/core";
import { toObservable } from "@angular/core/rxjs-interop";
import { TextZoom } from "@capacitor/text-zoom";
import { KeepAwake } from "@capacitor-community/keep-awake";
import { CapgoBrightness } from "@capgo/capacitor-brightness";
import { App } from "@capacitor/app";
import { Store } from "@ngxs/store";
import { combineLatest } from "rxjs";

import { RunningContextService } from "./running-context.service";
import { LoggingService } from "./logging.service";
import { IdleService } from "./idle.service";
import { OfflineFilesDownloadService } from "./offline-files-download.service";
import type { ApplicationState } from "../models";

@Service()
export class ScreenService {
    private readonly runningContextService = inject(RunningContextService);
    private readonly store = inject(Store);
    private readonly userIdleService = inject(IdleService);
    private readonly logger = inject(LoggingService);
    private readonly offlineFilesDownloadService = inject(OfflineFilesDownloadService);

    /**
     * Whether offline files are being downloaded right now. The download only goes on while the app is
     * awake, so a screen that goes off in the middle of one stops it, which is why it holds the screen on
     * for as long as it takes no matter what the battery optimization is set to.
     * It is a boolean of its own rather than the download itself, so that it only reacts to a download
     * starting and ending and not to every step it makes.
     */
    private readonly isDownloadingOfflineFiles = computed(() => this.offlineFilesDownloadService.downloadsInProgress().length > 0);
    private readonly isDownloadingOfflineFiles$ = toObservable(this.isDownloadingOfflineFiles);

    public initialize() {
        if (!this.runningContextService.isCapacitor) {
            return;
        }

        TextZoom.set({ value: 1.0 });
        App.addListener("appStateChange", (state) => {
            CapgoBrightness.restoreSystemBrightness();
            if (state.isActive) {
                this.logger.info("[Screen] App is active, watching idle and setting screen mode");
                this.setKeepScreenOn();
                this.userIdleService.watch();
            } else {
                this.logger.info("[Screen] App is inactive, stop watching idle and restoring the system brightness");
                this.userIdleService.stop();
            }
        });
        this.userIdleService.onIdleStart.subscribe(() => {
            if (this.store.selectSnapshot((s: ApplicationState) => s.configuration).batteryOptimizationType === "dark") {
                this.logger.info("[Screen] User is idle, setting brightness to 0.01");
                CapgoBrightness.setBrightness({ brightness: 0.01 });
            }
        });
        this.userIdleService.onIdleEnd.subscribe(() => {
            if (this.store.selectSnapshot((s: ApplicationState) => s.configuration).batteryOptimizationType === "dark") {
                this.logger.info("[Screen] User is active, restoring the system brightness");
                CapgoBrightness.restoreSystemBrightness();
            }
        });
        this.userIdleService.watch();

        combineLatest([
            this.store.select((state: ApplicationState) => state.configuration.batteryOptimizationType),
            this.isDownloadingOfflineFiles$
        ]).subscribe(() => this.setKeepScreenOn());
    }

    /**
     * Sets whether the screen is allowed to go off, which it is only when the user asked for it and there
     * is nothing going on that the screen going off would stop, see isDownloadingOfflineFiles.
     */
    private setKeepScreenOn() {
        const configuration = this.store.selectSnapshot((s: ApplicationState) => s.configuration);
        const isDownloading = this.isDownloadingOfflineFiles();
        this.logger.info(`[Screen] Battery optimization type: ${configuration.batteryOptimizationType}` +
            `${isDownloading ? ", keeping the screen on while offline files are downloaded" : ""}`);
        if (isDownloading || configuration.batteryOptimizationType !== "screen-off") {
            KeepAwake.keepAwake();
        } else {
            KeepAwake.allowSleep();
        }
    }
}
