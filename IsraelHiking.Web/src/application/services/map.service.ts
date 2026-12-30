import { inject, Service } from "@angular/core";
import { Store } from "@ngxs/store";
import { MAPLIBRE_WORKER_URL } from "@maplibre/ngx-maplibre-gl/config";
import type { ErrorEvent, FilterSpecification, GeoJSONFeature, LayerSpecification, Map, Point, PaddingOptions, RequestParameters, SourceSpecification, MapMovementEvent } from "maplibre-gl";

import { LoggingService } from "./logging.service";
import { SetFollowingPausedAction } from "../reducers/in-memory.reducer";
import { SpatialHelper } from "./spatial.helper";
import { DatabaseService, NO_OFFLINE_FILE_MESSAGE } from "./database.service";
import { OverpassTurboService } from "./overpass-turbo.service";
import { ResourcesService } from "./resources.service";
import { ToastService } from "./toast.service";
import { SetLocationAction } from "../reducers/location.reducer";
import { Urls } from "../urls";
import type { ApplicationState, Bounds, LatLngAltTime } from "../models";

@Service()
export class MapService {
    /**
     * The highest zoom the hillshade and the contours read the DEM at. The DEM has zoom 12 everywhere and higher
     * zooms only where there is data, up to 17, and every zoom above what an area has costs a request answered
     * with a 404 before the map falls back to the zoom below.
     */
    public static readonly DEM_MAX_ZOOM = 14;
    private resolve: (value?: void | PromiseLike<void>) => void;
    private readonly missingImagesArray: string[] = [];
    private currentMap: Map;

    private readonly loggingService = inject(LoggingService);
    private readonly databaseService = inject(DatabaseService);
    private readonly overpassTurboService = inject(OverpassTurboService);
    private readonly resources = inject(ResourcesService);
    private readonly toastService = inject(ToastService);
    private readonly store = inject(Store);
    private readonly maplibreWorkerUrl = inject(MAPLIBRE_WORKER_URL, { optional: true });

    public initializationPromise = new Promise<void>((resolve) => { this.resolve = resolve; });


    private initializeOncePromise: Promise<void> | null = null;

    /**
     * Loads maplibre, its workers and the protocols used by the map styles.
     * This is deliberately not part of the application initialization since screens that do not show
     * a map (landing, faq, etc.) should not pay for it - maplibre alone is around 200kb.
     * Routes that do show a map wait for this using the map resolver in the routes definition.
     */
    public initialize(): Promise<void> {
        this.initializeOncePromise ??= this.initializeOnce();
        return this.initializeOncePromise;
    }

    private async initializeOnce() {
        if (typeof window === "undefined") {
            return;
        }
        if (!this.isWebgl2Supported()) {
            this.showWebgl2IsNotSupported();
            return;
        }
        const maplibregl = await import("maplibre-gl");
        // The worker file name has no content hash, so the version is added to bust a stale cached copy after an upgrade.
        const workerUrl = `${this.maplibreWorkerUrl ?? "maplibre-gl-worker.mjs"}?v=${maplibregl.getVersion()}`;
        // This is needs to be specific since capacitor is not http protocol
        maplibregl.setWorkerUrl(this.getFullUrl(workerUrl));
        maplibregl.addProtocol("custom", (params) => this.databaseService.getCustomTile(params.url));
        maplibregl.addProtocol("slice", (params) => this.databaseService.getSliceTile(params.url));
        maplibregl.addProtocol("overpass", (params) => this.overpassTurboService.getOverpassResults(params.url));
        // "contour-worker" is a custom message added by maplibre-contour and is not a part of maplibre's
        // closed message types enum, so the dispatcher needs to be seen as accepting a free form message.
        const globalDispatcher = maplibregl.getGlobalDispatcher() as unknown as {
            registerMessageHandler: (type: string, handler: () => Promise<void>) => void;
            broadcast: (type: string, data: unknown) => Promise<unknown[]>;
        };
        const promise = new Promise<void>(resolve => {
            globalDispatcher.registerMessageHandler("contour-worker", async () => {
                await globalDispatcher.broadcast("contour-worker", {
                    demUrlPattern: "slice://mapeak.com/vector/data/raster-dem/{z}/{x}/{y}.webp",
                    encoding: "terrarium",
                    maxzoom: MapService.DEM_MAX_ZOOM,
                    sparse: true
                });
                resolve();
            });
        });
        const addProtocolWorkerUrl = this.getFullUrl("add-protocol-worker.js");
        maplibregl.importScriptInWorkers(addProtocolWorkerUrl);
        await Promise.all([
            promise,
            document.fonts.load("12px Noto Sans Cond Bold"),
            document.fonts.load("12px Noto Sans Bold"),
            document.fonts.load("12px Noto Sans Regular")
        ]);
        await document.fonts.ready;
    }

    /**
     * Maplibre can not create a map without WebGL2, and its own error leaves out the reason the browser gives for
     * not having it, which is logged here. The context is released since a browser only allows a few of them.
     */
    private isWebgl2Supported(): boolean {
        const canvas = document.createElement("canvas");
        let reason = "unknown";
        canvas.addEventListener("webglcontextcreationerror", (event: Event) => {
            reason = (event as WebGLContextEvent).statusMessage || reason;
        });
        const context = canvas.getContext("webgl2");
        if (context == null) {
            this.loggingService.error(`[Map] WebGL2 is not available, reason: ${reason}`);
            return false;
        }
        context.getExtension("WEBGL_lose_context")?.loseContext();
        return true;
    }

    private showWebgl2IsNotSupported() {
        this.toastService.confirm({
            message: this.resources.webgl2IsNotSupported,
            type: "Custom",
            customConfirmText: this.resources.testWebgl2,
            customDeclineText: this.resources.close,
            confirmAction: () => window.open(Urls.webgl2Test)
        });
    }

    public setMap(map: Map) {
        this.loggingService.info("[Map] Initializing map");
        this.currentMap = map;
        this.setTransformRequest(map);
        this.currentMap._zoomLevelsToOverscale = 4;
        this.resolve();

        this.currentMap.on("dragstart", this.onDragstart);
        this.currentMap.setMissingStyleImageResolver(this.resolveMissingStyleImage);
        this.currentMap.on("error", this.onError);
        this.currentMap.on("moveend", this.onMoveEnd);
        this.currentMap.on("webglcontextlost", this.onContextLost);
        this.currentMap.on("webglcontextrestored", this.onContextRestored);
    }

    public unsetMap() {
        this.loggingService.info("[Map] Uninitializing map");
        if (this.currentMap == null) {
            return;
        }
        this.currentMap.off("dragstart", this.onDragstart);
        this.currentMap.setMissingStyleImageResolver(null);
        this.currentMap.off("error", this.onError);
        this.currentMap.off("moveend", this.onMoveEnd);
        this.currentMap.off("webglcontextlost", this.onContextLost);
        this.currentMap.off("webglcontextrestored", this.onContextRestored);
        this.initializationPromise = new Promise<void>((resolve) => {
            this.resolve = resolve;
        });
        this.currentMap = null;
    }

    /**
     * Adds the user's token to the requests a map makes to our own API, whose subscribed layers are only
     * served to a subscribed user. The satellite imagery is named on its own since a style carries its
     * production address even when this client talks to its own API.
     */
    public setTransformRequest(map: Map) {
        map.setTransformRequest((url: string): RequestParameters => {
            if (!Urls.isOwnApiAddress(url) && !url.startsWith(Urls.satelliteTiles)) {
                return { url };
            }
            const token = this.store.selectSnapshot((state: ApplicationState) => state.userState).token;
            return token ? { url, headers: { Authorization: `Bearer ${token}` } } : { url };
        });
    }

    public async addArrowToMap(map: Map) {
        const fullUrl = this.getFullUrl("content/arrow.png");
        const image = await map.loadImage(fullUrl);
        map.addImage("arrow", image.data, { sdf: true });
    }

    public getFullUrl(relativePath: string): string {
        if (typeof document === "undefined") {
            return relativePath;
        }
        const linkEl = document.createElement("a");
        linkEl.href = relativePath;
        return linkEl.href;
    }

    private readonly onDragstart = () => {
        this.store.dispatch(new SetFollowingPausedAction(true));
    }

    private readonly resolveMissingStyleImage = async (id: string) => {
        if (!/^http/.test(id)) {
            return;
        }
        if (this.missingImagesArray.includes(id)) {
            return;
        }
        this.missingImagesArray.push(id);
        const image = await this.currentMap.loadImage(id);
        this.currentMap.addImage(id, image.data);
    }

    /**
     * Losing the webgl context leaves the map blank, and maplibre only redraws it if the browser
     * follows with a restore event, which does not always happen on mobile. These two lines tell
     * a blank map caused by the context from a blank map caused by anything else.
     */
    private readonly onContextLost = () => {
        this.loggingService.warning("[Map] Lost the webgl context");
    }

    private readonly onContextRestored = () => {
        this.loggingService.info("[Map] The webgl context was restored");
    }

    /**
     * Logs the errors of the map, but not a tile answered with a 404, which is how the DEM leaves out the zooms it
     * has no data for and is shown from the zoom below.
     */
    private readonly onError = (e: ErrorEvent) => {
        if (e?.error?.message?.includes("418") || (e?.error as { status?: number })?.status === 404) {
            return;
        }
        if (e?.error?.message?.includes(NO_OFFLINE_FILE_MESSAGE)) {
            this.loggingService.warning("[Map] " + e.error.message);
            return;
        }
        this.loggingService.error("[Map] Error: " + e?.error?.message);
    }

    public readonly onMoveEnd = (e: DragEvent | MapMovementEvent) => {
        if (!e || !this.currentMap) {
            return;
        }
        const centerLatLon = this.currentMap.getCenter();
        const zoom = this.currentMap.getZoom();
        const currentLocation = this.store.selectSnapshot((state: ApplicationState) => state.locationState);
        if (currentLocation.longitude === centerLatLon.lng && currentLocation.latitude === centerLatLon.lat && currentLocation.zoom === zoom) {
            return;
        }
        this.store.dispatch(new SetLocationAction(centerLatLon.lng, centerLatLon.lat, zoom));
    }

    public getMapBounds(): Bounds {
        const bounds = this.currentMap.getBounds();
        return SpatialHelper.mBBoundsToBounds(bounds);
    }

    public project(latlng: LatLngAltTime): Point {
        return this.currentMap.project(latlng);
    }

    /**
     * The features the map currently draws from the tiles of the given layers.
     * @param layers the layers to read, all of which have to be on the map
     * @param filter limits the features to those that match it, which is done by the map itself and is
     * far cheaper than reading every point of the tile only to throw most of them away - a tile of a
     * dense area holds tens of thousands of points of which a caller usually wants a fraction.
     */
    public getFeaturesFromTiles(layers: string[], filter?: FilterSpecification): GeoJSONFeature[] {
        if (this.currentMap == null) {
            // Map is not ready yet
            return [];
        }
        if (layers.some(layer => !this.currentMap.getLayer(layer))) {
            return [];
        }
        return this.currentMap.queryRenderedFeatures({ layers, filter });
    }

    public isMoving(): boolean {
        return this.currentMap?.isMoving() ?? false;
    }

    /**
     * Resolves once the map has stopped moving and holds the tiles of what it shows, which is when
     * {@link getFeaturesFromTiles} has what a move brought into view.
     */
    public async waitForIdle() {
        await this.initializationPromise;
        if (this.currentMap.isMoving() || !this.currentMap.areTilesLoaded()) {
            await this.currentMap.once("idle");
        }
    }

    public async fitBounds(bounds: Bounds, padding = 50, smallScreenPadding?: PaddingOptions) {
        await this.initializationPromise;
        const maxZoom = Math.max(this.currentMap.getZoom(), 16);
        const mbBounds = SpatialHelper.boundsToMBBounds(bounds);

        this.store.dispatch(new SetFollowingPausedAction(true));
        this.currentMap.fitBounds(mbBounds, {
            maxZoom,
            padding: this.getPadding(padding, smallScreenPadding)
        });
    }

    private getPadding(padding: number, smallScreenPadding?: PaddingOptions) {
        if (!smallScreenPadding) {
            return padding;
        }
        if (window.innerWidth >= 550) {
            return padding;
        }
        return smallScreenPadding;
    }

    public async flyTo(latLng: LatLngAltTime, zoom?: number) {
        await this.initializationPromise;
        if (!zoom) {
            zoom = this.currentMap.getZoom();
        }
        if (SpatialHelper.getDistance(this.currentMap.getCenter(), latLng) < 0.0001 &&
            Math.abs(zoom - this.currentMap.getZoom()) < 0.01) {
            // ignoring flyto for small coordinates change:
            // this happens due to route percision reduce which causes another map move.
            return;
        }
        this.store.dispatch(new SetFollowingPausedAction(true));
        this.currentMap.flyTo({ center: latLng, zoom });
    }

    /** Moves the map at once to where the user is looking on another map over it, such as the rain radar's */
    public async jumpTo(latLng: LatLngAltTime, zoom: number) {
        await this.initializationPromise;
        this.store.dispatch(new SetFollowingPausedAction(true));
        this.currentMap.jumpTo({ center: latLng, zoom });
    }

    public async moveToWithCurrentZoom(center: LatLngAltTime, bearing: number, duration: number) {
        if (!this.currentMap) {
            return;
        }
        await this.initializationPromise;
        this.currentMap.easeTo({
            bearing,
            center,
            zoom: this.currentMap.getZoom(),
            duration,
            animate: true,
            easing: (x) => x,
            offset: [0, 100]
        });
    }

    public addSource(sourceId: string, source: SourceSpecification) {
        this.currentMap.addSource(sourceId, source);
    }

    public addLayer(layer: LayerSpecification) {
        this.currentMap.addLayer(layer);
    }
}
