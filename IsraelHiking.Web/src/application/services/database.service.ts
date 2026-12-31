import { inject, NgZone, Service } from "@angular/core";
import { HttpClient, HttpErrorResponse } from "@angular/common/http";
import { Store } from "@ngxs/store";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { firstValueFrom } from "rxjs";
import { auditTime, timeout } from "rxjs/operators";
import { deepmergeCustom } from "deepmerge-ts";
import Dexie from "dexie";
import type { GetResourceResponse } from "maplibre-gl";

import { LoggingService } from "./logging.service";
import { RunningContextService } from "./running-context.service";
import { createNotFoundError, PmTilesService } from "./pmtiles.service";
import { RouteStrings } from "./hash.service";
import { AVAILABLE_LANGUAGES, initialState } from "../reducers/initial-state";
import { ClearHistoryAction } from "../reducers/routes.reducer";
import { SetSelectedPoiAction } from "../reducers/poi.reducer";
import { SetLastOfflineDetectedDate } from "../reducers/offline.reducer";
import type { ApplicationState, Language, MutableApplicationState, RouteData, ShareUrl, Trace } from "../models";

/**
 * Prefix of the error thrown when a tile can't be fetched and there's no offline file to fall back to.
 * This is expected when the device is offline and the relevant area was not downloaded, so it is logged as a warning.
 */
export const NO_OFFLINE_FILE_MESSAGE = "There's no offline file";

@Service()
export class DatabaseService {
    private static readonly STATE_FILE_NAME = "state.json";
    /** Holds the state only while it is written, until it is renamed */
    private static readonly NEW_STATE_FILE_NAME = "state-new.json";
    private static readonly POIS_UPLOAD_QUEUE_FILE_PREFIX = "upload-queue-";
    private static readonly SHARE_URLS_DB_NAME = "ShareUrls";
    private static readonly SHARE_URLS_TABLE_NAME = "shareUrls";
    private static readonly TRACES_DB_NAME = "Traces";
    private static readonly TRACES_TABLE_NAME = "traces";
    /**
     * How long after the server could not be reached a tile that has an offline file is read from it without asking
     * the server first. Without it every zoom the map falls back through for a tile the file does not have would wait
     * for the server again on a slow connection.
     */
    private static readonly SKIP_SERVER_AFTER_FAILURE_MS = 30000;

    private shareUrlsCache: Dexie;
    private tracesCache: Dexie;
    private updating = false;
    private stateSubscriptionTimeout: ReturnType<typeof setTimeout>;
    private lastServerFailureTime = 0;

    private readonly loggingService = inject(LoggingService);
    private readonly runningContextService = inject(RunningContextService);
    private readonly pmTilesService = inject(PmTilesService);
    private readonly httpClient = inject(HttpClient);
    private readonly store = inject(Store);
    private readonly ngZone = inject(NgZone);

    /**
     * The language a page embedding the map asks for with `?language=`, in the short codes `/poi` links use, so the
     * map opens in the language of the page around it instead of the browser's.
     */
    private getIFrameLanguage(): Language | undefined {
        const language = new URLSearchParams(window.location.search).get(RouteStrings.LANGUAGE);
        return AVAILABLE_LANGUAGES.find(l => l.code.split("-")[0] === language);
    }

    public async initialize() {
        if (typeof window === "undefined") {
            return;
        }
        this.shareUrlsCache = new Dexie(DatabaseService.SHARE_URLS_DB_NAME);
        this.shareUrlsCache.version(1).stores({
            shareUrls: "id"
        });
        this.tracesCache = new Dexie(DatabaseService.TRACES_DB_NAME);
        this.tracesCache.version(1).stores({
            traces: "id"
        });
        if (this.runningContextService.isIFrame) {
            initialState.layersState.visiblePoisCategories = [];
            initialState.configuration.language = this.getIFrameLanguage() ?? initialState.configuration.language;
            this.store.reset(initialState);
            return;
        }
        let storedState = initialState;
        const upgradedState = await this.initialStateUpgrade(await this.readFile<MutableApplicationState>(DatabaseService.STATE_FILE_NAME));
        if (upgradedState != null) {
            storedState = upgradedState;
        } else {
            // initial load ever:
            this.loggingService.info("[Database] There is no stored state, starting from the initial one");
            if (this.runningContextService.isMobile) {
                initialState.locationState.zoom = 10;
                initialState.gpsState.tracking = "tracking";
            }
            await this.updateState(initialState);
        }

        this.store.reset(storedState);
        this.ngZone.runOutsideAngular(() => {
            this.stateSubscriptionTimeout = setTimeout(() => {
                // Do this only inside the setTimeout to avoid causing angular hydration to delay
                this.store.select(s => s).pipe(auditTime(2000)).subscribe((state: ApplicationState) => {
                    this.updateState(state);
                });
            }, 3000)
        })
    }

    /**
     * Handles the "custom" protocol, registered by the map service.
     */
    public async getCustomTile(url: string): Promise<GetResourceResponse<ArrayBuffer>> {
        const data = await this.pmTilesService.getTileByUrl(url);
        return { data };
    }

    /**
     * Handles the "slice" protocol, registered by the map service.
     * Falls back to the offline files when the server can not be reached, and reads them without asking the server
     * for a while after that, see SKIP_SERVER_AFTER_FAILURE_MS. A tile the server answers it does not have is a 404
     * and not a sign of being offline, since the DEM has its higher zooms only where there is data.
     */
    public async getSliceTile(url: string): Promise<GetResourceResponse<ArrayBuffer>> {
        // slice://mapeak.com/vector/data/mapeak-schema/{z}/{x}/{y}.mvt
        const splitUrl = url.split("/");
        const type = splitUrl[splitUrl.length - 4];
        const z = +splitUrl[splitUrl.length - 3];
        const x = +splitUrl[splitUrl.length - 2];
        const y = +(splitUrl[splitUrl.length - 1].split(".")[0]);
        const offlineAvailable = await this.pmTilesService.isOfflineFileAvailable(z, x, y, type);
        if (offlineAvailable && this.isSkippingServer()) {
            return { data: await this.pmTilesService.getTileByType(z, x, y, type) };
        }
        try {
            const response = await firstValueFrom(this.httpClient.get(url.replace("slice://", "https://"), { observe: "response", responseType: "arraybuffer" })
                .pipe(offlineAvailable ? timeout(2000) : timeout(60000)));
            if (!response.ok) {
                throw new Error(`Failed to get ${url}: ${response.status}`);
            }
            const data = response.body ?? new ArrayBuffer(0);
            return { data, cacheControl: response.headers.get("Cache-Control"), expires: response.headers.get("Expires") };
        } catch (ex) {
            if (ex instanceof HttpErrorResponse && ex.status === 404) {
                throw createNotFoundError(`Tile ${z}/${x}/${y} of ${type} is not on the server`);
            }
            // Timeout or other error
            this.skipServerForAWhile(`${z}/${x}/${y} of ${type}`, ex as Error);
            if (offlineAvailable === false) {
                if (!this.store.selectSnapshot((s: ApplicationState) => s.offlineState.isSubscribed)) {
                    this.store.dispatch(new SetLastOfflineDetectedDate(new Date()));
                }
                throw new Error(`${NO_OFFLINE_FILE_MESSAGE} for tile ${z}/${x}/${y} of ${type}, ` +
                    `and the server could not be reached: ${(ex as Error).message}`, { cause: ex });
            }
            return { data: await this.pmTilesService.getTileByType(z, x, y, type) };
        }
    }

    private isSkippingServer(): boolean {
        return Date.now() - this.lastServerFailureTime < DatabaseService.SKIP_SERVER_AFTER_FAILURE_MS;
    }

    /**
     * Reads the tiles that have an offline file from it without asking the server, starting now, after a request to
     * the server failed. Only the request that starts skipping the server is logged, since the requests already
     * waiting on it fail along with it.
     */
    private skipServerForAWhile(tile: string, error: Error) {
        if (!this.isSkippingServer()) {
            this.loggingService.info(`[Slice] The server could not be reached for ${tile}, reading the offline files ` +
                `without asking it for the next ${DatabaseService.SKIP_SERVER_AFTER_FAILURE_MS / 1000}s: ${error.message}`);
        }
        this.lastServerFailureTime = Date.now();
    }

    public async uninitialize() {
        clearTimeout(this.stateSubscriptionTimeout);
        // reduce database size and memory footprint
        this.store.dispatch(new ClearHistoryAction());
        this.store.dispatch(new SetSelectedPoiAction(null));
        const finalState = this.store.selectSnapshot((s: ApplicationState) => s);
        await this.updateState(finalState);
    }

    public async deleteAllData(): Promise<void> {
        this.loggingService.info("[Database] Deleting all the databases");
        this.store.reset(initialState);
        const { files } = await Filesystem.readdir({ path: "", directory: Directory.Library });
        await Promise.all(files.filter(f => f.name.startsWith(DatabaseService.POIS_UPLOAD_QUEUE_FILE_PREFIX))
            .map(f => Filesystem.deleteFile({ path: f.name, directory: Directory.Library })));
        for (const database of [this.shareUrlsCache, this.tracesCache]) {
            database?.close({ disableAutoOpen: false });
        }
        const databaseNames = [DatabaseService.SHARE_URLS_DB_NAME, DatabaseService.TRACES_DB_NAME];
        await Promise.all(databaseNames.map(databaseName => Dexie.delete(databaseName)));
        await this.saveState(initialState);
    }

    /**
     * The content of a file, null only when there is no such file. One that can't be read right now is an error, so
     * that it is not replaced as if it was never there.
     * @remarks The files are kept outside of the web view on a device, since the system can delete its storage.
     */
    private async readFile<T>(fileName: string): Promise<T | null> {
        const { files } = await Filesystem.readdir({ path: "", directory: Directory.Library });
        if (!files.some(f => f.name === fileName)) {
            return null;
        }
        const { data } = await Filesystem.readFile({ path: fileName, directory: Directory.Library, encoding: Encoding.UTF8 });
        return this.deserialize<T>(data as string);
    }

    /**
     * Marks the dates, which json would otherwise turn into strings that can not be told apart from the ones that
     * were strings to begin with, such as the timestamps of a route's points.
     */
    private serialize(value: object): string {
        return JSON.stringify(value, function (this: Record<string, unknown>, key: string, item: unknown) {
            return this[key] instanceof Date ? { $date: item } : item;
        });
    }

    /** @see serialize */
    private deserialize<T>(json: string): T {
        return JSON.parse(json, (_, item) => item?.$date != null ? new Date(item.$date) : item) as T;
    }

    /**
     * Leaves out what is not worth storing on every change: the state that lives only until the app closes and the
     * undo history of the routes. It is renamed only once all of it was written, so that closing the app in the middle
     * does not leave a part of a state.
     */
    private async saveState(state: ApplicationState): Promise<void> {
        await Filesystem.writeFile({
            path: DatabaseService.NEW_STATE_FILE_NAME,
            data: this.serialize({
                ...state,
                inMemoryState: undefined,
                routes: { ...state.routes, past: [], future: [] }
            }),
            directory: Directory.Library,
            encoding: Encoding.UTF8
        });
        await Filesystem.rename({
            from: DatabaseService.NEW_STATE_FILE_NAME,
            to: DatabaseService.STATE_FILE_NAME,
            directory: Directory.Library
        });
    }

    private async updateState(state: ApplicationState) {
        if (this.updating) {
            return;
        }
        this.updating = true;
        try {
            await this.saveState(state);
        } catch (ex) {
            this.loggingService.warning("[Database] Unable to store the state: " + (ex as Error).message);
        } finally {
            this.updating = false;
        }
    }

    /**
     * Keeps a feature that waits to be uploaded in a file of its own and not in the state, as it can hold images,
     * which would otherwise be written again on every change of the state.
     */
    public async addPoiToUploadQueue(feature: GeoJSON.Feature): Promise<void> {
        await Filesystem.writeFile({
            path: this.getUploadQueueFileName(feature.properties.poiId),
            data: this.serialize(feature),
            directory: Directory.Library,
            encoding: Encoding.UTF8
        });
    }

    public getPoiFromUploadQueue(featureId: string): Promise<GeoJSON.Feature | null> {
        return this.readFile<GeoJSON.Feature>(this.getUploadQueueFileName(featureId));
    }

    public removePoiFromUploadQueue(featureId: string): Promise<void> {
        return Filesystem.deleteFile({ path: this.getUploadQueueFileName(featureId), directory: Directory.Library });
    }

    private getUploadQueueFileName(featureId: string): string {
        return `${DatabaseService.POIS_UPLOAD_QUEUE_FILE_PREFIX}${featureId}.json`;
    }

    public async storeShareUrl(shareUrl: ShareUrl): Promise<void> {
        await this.shareUrlsCache.table(DatabaseService.SHARE_URLS_TABLE_NAME).put(shareUrl);
    }

    public getShareUrlById(id: string): Promise<ShareUrl> {
        return this.shareUrlsCache.table(DatabaseService.SHARE_URLS_TABLE_NAME).get(id);
    }

    public deleteShareUrlById(id: string): Promise<void> {
        return this.shareUrlsCache.table(DatabaseService.SHARE_URLS_TABLE_NAME).delete(id);
    }

    public async storeTrace(trace: Trace): Promise<void> {
        await this.tracesCache.table(DatabaseService.TRACES_TABLE_NAME).put(trace);
    }

    public getTraceById(id: string): Promise<Trace> {
        return this.tracesCache.table(DatabaseService.TRACES_TABLE_NAME).get(id);
    }

    public deleteTraceById(id: string): Promise<void> {
        return this.tracesCache.table(DatabaseService.TRACES_TABLE_NAME).delete(id);
    }

    /**
     * Where the state was kept before it had a file. The database is deleted only once the file holds the state, so
     * that a migration that was cut in the middle starts over.
     * HM TODO: remove 31.12.2027
     */
    private async migrateStateFromDatabase(): Promise<MutableApplicationState | null> {
        this.loggingService.info("[Database] There is no saved state, looking for it in the database");
        const database = new Dexie("State");
        if (!(await Dexie.exists(database.name))) {
            return null;
        }
        database.version(1).stores({
            state: "id"
        });
        const dbState = await database.table("state").get("state");
        if (dbState != null) {
            await this.migrateUploadPoiQueue(dbState.state.offlineState.uploadPoiQueue);
            await this.saveState(dbState.state);
        }
        await database.delete();
        return dbState?.state ?? null;
    }

    /** Where the features waiting to be uploaded were kept before each had a file */
    private async migrateUploadPoiQueue(featureIds: string[]): Promise<void> {
        const database = new Dexie("UploadQueue");
        database.version(1).stores({
            uploadQueue: "properties.poiId"
        });
        const features = await database.table<GeoJSON.Feature>("uploadQueue").bulkGet(featureIds);
        await Promise.all(features.filter(f => f != null).map(feature => this.addPoiToUploadQueue(feature)));
        await database.delete();
    }

    /**
     * Brings the state a previous version stored to what this one expects, wherever that version kept it. Returns
     * null when no version ever stored one.
     */
    private async initialStateUpgrade(savedState: MutableApplicationState | null): Promise<MutableApplicationState | null> {
        const dbState = savedState ?? await this.migrateStateFromDatabase();
        if (dbState == null) {
            return null;
        }
        const storedState = deepmergeCustom({ mergeArrays: false })(initialState, dbState) as unknown as MutableApplicationState;
        if (+dbState.configuration.version < initialState.configuration.version) {
            storedState.configuration.version = initialState.configuration.version;
            storedState.layersState.baseLayers = initialState.layersState.baseLayers;
            storedState.layersState.overlays = initialState.layersState.overlays;
        }
        storedState.inMemoryState = initialState.inMemoryState;
        if (!this.runningContextService.isCapacitor) {
            storedState.routes = initialState.routes;
            storedState.poiState = initialState.poiState;
            storedState.gpsState = initialState.gpsState;
            storedState.routeEditingState.editMode = initialState.routeEditingState.editMode;
        }
        this.replaceRoutesStateWithVisibility(storedState.routes.present);
        return storedState;
    }

    /** Older versions stored a single state for a route, which was either hidden or one of several visible states. */
    private replaceRoutesStateWithVisibility(routes: (RouteData & { state?: string })[]) {
        for (const route of routes) {
            route.visible ??= route.state !== "Hidden";
            delete route.state;
        }
    }
}
