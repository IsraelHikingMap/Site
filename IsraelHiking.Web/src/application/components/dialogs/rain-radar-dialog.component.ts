import { Component, computed, DestroyRef, inject, signal } from "@angular/core";
import { Dir } from "@angular/cdk/bidi";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { MatIconButton } from "@angular/material/button";
import { MatDialog, MatDialogClose } from "@angular/material/dialog";
import { MatSlider, MatSliderThumb } from "@angular/material/slider";
import { LayerComponent, MapComponent, RasterDemSourceComponent } from "@maplibre/ngx-maplibre-gl";
import { Store } from "@ngxs/store";
import { filter, interval, Subject, switchMap } from "rxjs";
import { App } from "@capacitor/app";
import type { ColorReliefLayerSpecification, Map, StyleSpecification } from "maplibre-gl";
import type { ExpressionSpecification } from "@maplibre/maplibre-gl-style-spec";

import { LayersComponent } from "../shared/map/layers.component";
import { MapOverlayComponent } from "../shared/map/map-overlay.component";
import { ZoomComponent } from "../shared/zoom.component";
import { OsmAttributionComponent } from "../shared/osm-attribution.component";
import { RoutesPathComponent } from "../shared/map/routes-path.component";
import { LocationMarkerComponent } from "../shared/map/location-marker.component";
import { WindParticlesComponent } from "../shared/map/wind-particles.component";
import { ResourcesService } from "../../services/resources.service";
import { DefaultStyleService } from "../../services/default-style.service";
import { SelectedRouteService } from "../../services/selected-route.service";
import { WeatherService } from "../../services/weather.service";
import { MapService } from "../../services/map.service";
import { ToastService } from "../../services/toast.service";
import { Urls } from "../../urls";
import type { ApplicationState, RadarFrames, RadarFrame, WindLevel } from "../../models";

/** How far back from the latest radar scan of the area in view the frames go, enough to see which way the rain is heading */
const TIMELINE_SECONDS = 30 * 60;

/** How long each frame is shown - the server lists a frame a minute, moving the rain between its radar scans */
const FRAME_MILLISECONDS = 200;

/** How often the frames are fetched again while the dialog is open, as the server lists a new frame every minute */
const REFRESH_MILLISECONDS = 60 * 1000;

/** Up to this zoom the particles follow the wind about 3 km up, which moves the rain clouds, above it the wind near the ground */
const CLOUD_WIND_MAX_ZOOM = 11;

/** How long the latest scan of the area stays before its forecast plays, so the last rain the radar saw can be read */
const HOLD_LATEST_MILLISECONDS = 1500;

/** The zoom the radar values are read at, above it the map interpolates the values so the rain stays smooth, not blocky */
const RADAR_DATA_MAX_ZOOM = 8;

/**
 * How the tiles carry the rain's reflectivity: the red channel is twice the dBZ plus 32. They are read as a DEM, so the map
 * interpolates the values themselves before coloring them, which keeps the rain smooth at any zoom.
 */
const RADAR_VALUE_ENCODING = { redFactor: 0.5, greenFactor: 0, blueFactor: 0, baseShift: 32 };

/** The rain's reflectivity in dBZ to its color, from drizzle to hail, transparent where it is too light to matter */
const RAIN_COLORS: ExpressionSpecification = ["interpolate", ["linear"], ["elevation"],
    7, "rgba(155,225,255,0)", 10, "rgba(155,225,255,0.75)", 20, "rgba(74,184,240,0.8)", 28, "rgba(30,120,215,0.85)",
    35, "rgba(21,80,170,0.9)", 40, "rgba(253,216,53,0.9)", 45, "rgba(255,160,0,0.92)", 50, "rgba(244,81,30,0.95)",
    55, "rgba(194,24,91,0.95)", 65, "rgba(150,0,200,0.95)"];

/**
 * The paint of the frame on screen and of the frames hidden under it. The frames swap in one go, with no opacity transition -
 * two half faded frames would show lighter rain and flash on every frame.
 */
const SHOWN_FRAME_PAINT: ColorReliefLayerSpecification["paint"] = {
    "color-relief-color": RAIN_COLORS,
    "color-relief-opacity": 1,
    "color-relief-opacity-transition": { duration: 0, delay: 0 }
};
const HIDDEN_FRAME_PAINT: ColorReliefLayerSpecification["paint"] = { ...SHOWN_FRAME_PAINT, "color-relief-opacity": 0 };

export type RainRadarFrameDetails = {
    key: string;
    time: string;
    tiles: string[];
    isForecast: boolean;
};

/**
 * The rain of the last half hour around the map center and the server's forecast of the next minutes, played in a loop over
 * the base map and the user's routes, with the wind of the current hour moving over it, so they can tell whether it is
 * coming their way. The half hour ends at the latest radar scan of the area in view, since each region scans and publishes
 * at its own pace, where the forecast takes over, and follows the map as it moves.
 */
@Component({
    selector: "rain-radar-dialog",
    templateUrl: "./rain-radar-dialog.component.html",
    host: { class: "block h-full" },
    imports: [Dir, MatDialogClose, MatIconButton, MatSlider, MatSliderThumb, MapComponent, LayersComponent, RoutesPathComponent, LocationMarkerComponent, WindParticlesComponent, MapOverlayComponent, ZoomComponent, OsmAttributionComponent, RasterDemSourceComponent, LayerComponent]
})
export class RainRadarDialogComponent {
    public readonly resources = inject(ResourcesService);
    public readonly radarDataSourcesUrl = Urls.radarDataSources;
    public readonly radarDataMaxZoom = RADAR_DATA_MAX_ZOOM;
    public readonly radarValueEncoding = RADAR_VALUE_ENCODING;
    public readonly shownFramePaint = SHOWN_FRAME_PAINT;
    public readonly hiddenFramePaint = HIDDEN_FRAME_PAINT;

    public readonly style: StyleSpecification;
    public readonly center: [number, number];
    public readonly zoom: number;
    public readonly routesGeoJson: GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.Point>;
    public readonly frames = signal<RainRadarFrameDetails[]>([]);
    public readonly frameIndex = signal(0);
    public readonly isPlaying = signal(true);
    public readonly frame = computed(() => this.frames()[this.frameIndex()]);
    public readonly latestScanIndex = computed(() => this.frames().filter(frame => !frame.isForecast).length - 1);
    /** Which wind the particles show, as it changes with the zoom */
    public readonly windLevel = signal<WindLevel>("700hPa");
    public readonly windLabel = computed(() =>
        this.windLevel() === "700hPa" ? this.resources.windAtCloudHeight : this.resources.windNearTheGround);
    /** Where on the timeline the forecast starts, in percent, marked so it is not taken for what the radar saw */
    public readonly forecastStart = computed(() => {
        const frames = this.frames();
        const latest = this.latestScanIndex();
        return latest < 0 || latest === frames.length - 1 ? null : latest / (frames.length - 1) * 100;
    });

    private readonly defaultStyleService = inject(DefaultStyleService);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly weatherService = inject(WeatherService);
    private readonly mapService = inject(MapService);
    private readonly toastService = inject(ToastService);
    private readonly store = inject(Store);
    private readonly destroyRef = inject(DestroyRef);

    private readonly mapCenters = new Subject<[number, number]>();

    private map: Map;
    private frameShownAt = 0;

    constructor() {
        const location = this.store.selectSnapshot((state: ApplicationState) => state.locationState);
        this.style = this.defaultStyleService.getStyleWithPlaceholders();
        this.center = [location.longitude, location.latitude];
        this.zoom = location.zoom;
        this.windLevel.set(this.getWindLevel(this.zoom));
        const routes = this.store.selectSnapshot((state: ApplicationState) => state.routes.present);
        this.routesGeoJson = {
            type: "FeatureCollection",
            features: routes.filter(route => route.state !== "Hidden").flatMap(route => this.selectedRouteService.createFeaturesForRoute(route))
        };
        this.mapCenters.pipe(switchMap(center => this.getFramesAt(center)), filter(frames => frames != null), takeUntilDestroyed())
            .subscribe(frames => this.replaceFrames(frames));
        interval(FRAME_MILLISECONDS).pipe(filter(() => this.isPlaying() && this.frames().length > 0), takeUntilDestroyed())
            .subscribe(() => this.playNextFrame());
        interval(REFRESH_MILLISECONDS).pipe(takeUntilDestroyed()).subscribe(() => this.refreshFrames());
        const appStateListener = App.addListener("appStateChange", state => state.isActive && this.refreshFrames());
        this.destroyRef.onDestroy(async () => (await appStateListener).remove());
        this.mapCenters.next(this.center);
    }

    /** Covers the whole screen, without the rounded corners of a dialog */
    public static openDialog(matDialog: MatDialog) {
        matDialog.open(RainRadarDialogComponent, {
            width: "100vw",
            maxWidth: "100vw",
            height: "100dvh",
            maxHeight: "100dvh",
            panelClass: "full-screen-dialog"
        });
    }

    public togglePlaying() {
        this.isPlaying.update(isPlaying => !isPlaying);
    }

    /** Shows the frame under the timeline's thumb while it is dragged, and stays on it */
    public selectFrame(index: number) {
        this.isPlaying.set(false);
        this.displayFrame(index);
    }

    /** Takes the main map along behind the dialog, so it is already there with its tiles loaded when the dialog closes */
    public mapMoved() {
        if (this.map == null) {
            return;
        }
        const center = this.map.getCenter();
        this.mapService.jumpTo(center, this.map.getZoom());
        this.mapCenters.next([center.lng, center.lat]);
        this.windLevel.set(this.getWindLevel(this.map.getZoom()));
    }

    public mapLoaded(map: Map) {
        this.map = map;
        this.mapService.setTransformRequest(map);
        this.mapService.addArrowToMap(map);
    }

    private getWindLevel(zoom: number): WindLevel {
        return zoom <= CLOUD_WIND_MAX_ZOOM ? "700hPa" : "10m";
    }

    /**
     * Fetches the frames of the area in view again, so a dialog left open, or an app brought back after hours in the
     * background, does not keep playing rain that is long gone.
     */
    private refreshFrames() {
        const center = this.map?.getCenter();
        this.mapCenters.next(center == null ? this.center : [center.lng, center.lat]);
    }

    /**
     * The frames of the half hour that ends at the latest radar scan at a point - the newest listed one where no radar
     * reaches - followed by its forecast. A listed moment past the area's latest scan is forecast even when it is listed as
     * past, since the server forecasts each region from its own latest scan.
     */
    private async getFramesAt([longitude, latitude]: [number, number]): Promise<RainRadarFrameDetails[] | null> {
        try {
            const [radarFrames, latest] = await Promise.all([
                this.weatherService.getRadarFrames(),
                this.weatherService.getLatestRadarScan(latitude, longitude).catch((): null => null)
            ]);
            const language = this.store.selectSnapshot((state: ApplicationState) => state.configuration.language).code;
            const past = radarFrames.radar.past;
            const end = latest?.time ?? past[past.length - 1].time;
            return [...past, ...radarFrames.radar.nowcast].filter(frame => frame.time >= end - TIMELINE_SECONDS)
                .map(frame => this.getFrameDetails(frame, radarFrames, language, end));
        } catch (ex) {
            if (this.frames().length === 0) {
                this.toastService.error(ex, this.resources.unexpectedErrorPleaseTryAgainLater);
            }
            return null;
        }
    }

    /**
     * Swaps in the frames of the area in view, the layers of the frames both share staying on the map. The frame on screen
     * stays when it is one of them, so the rain does not blink while the tiles of another frame load. Otherwise the loop starts
     * from the oldest frame, which is the first one the map requests tiles for, so it plays as soon as they arrive.
     */
    private replaceFrames(frames: RainRadarFrameDetails[]) {
        const current = this.frames();
        if (frames.length === current.length && frames.every((frame, index) => frame.key === current[index].key)) {
            return;
        }
        const shownIndex = frames.findIndex(frame => frame.key === this.frame()?.key);
        this.frames.set(frames);
        this.displayFrame(shownIndex >= 0 ? shownIndex : 0);
    }

    private displayFrame(index: number) {
        this.frameIndex.set(index);
        this.frameShownAt = Date.now();
    }

    /**
     * Restarts from the oldest frame when the frame on screen waits for tiles, as after a zoom, since the map requests the
     * oldest frame's tiles first - staying put would wait for the frames before it as well.
     */
    private playNextFrame() {
        if (!this.isFrameLoaded(this.frame())) {
            if (this.frameIndex() !== 0) {
                this.displayFrame(0);
            }
            return;
        }
        if (this.canAdvance()) {
            this.displayFrame((this.frameIndex() + 1) % this.frames().length);
        }
    }

    /**
     * Waits for the tiles of the next frame only, or the timeline would run ahead of the rain it shows, and holds the
     * latest scan a little longer. Waiting for every frame's tiles froze the animation on each zoom.
     */
    private canAdvance(): boolean {
        const frames = this.frames();
        if (!this.isFrameLoaded(frames[(this.frameIndex() + 1) % frames.length])) {
            return false;
        }
        return this.frameIndex() !== this.latestScanIndex() || Date.now() - this.frameShownAt >= HOLD_LATEST_MILLISECONDS;
    }

    private isFrameLoaded(frame: RainRadarFrameDetails): boolean {
        return this.map?.getSource(frame.key) != null && this.map.isSourceLoaded(frame.key);
    }

    /**
     * The raw reflectivity tiles of a frame, smoothed to the resolution of its radar. A forecast frame is keyed and
     * addressed by the scan it is forecast from, as its time is listed again once a newer scan comes in - forecast anew,
     * or seen by the radar - and its tiles kept on the map or in the browser's cache would show the old forecast.
     */
    private getFrameDetails(frame: RadarFrame, radarFrames: RadarFrames, language: string, latestScan: number): RainRadarFrameDetails {
        const isForecast = frame.time > latestScan;
        const scan = isForecast ? `?scan=${latestScan}` : "";
        return {
            key: `rain-radar-${frame.time}${isForecast ? `-${latestScan}` : ""}`,
            time: new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" }).format(new Date(frame.time * 1000)),
            tiles: [`${radarFrames.host}${frame.path}/512/{z}/{x}/{y}/255/1_0.png${scan}`],
            isForecast
        };
    }
}
