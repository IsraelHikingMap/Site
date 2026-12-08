import { Component, computed, inject, signal } from "@angular/core";
import { Dir } from "@angular/cdk/bidi";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { MatIconButton } from "@angular/material/button";
import { MatDialog, MatDialogClose } from "@angular/material/dialog";
import { MatSlider, MatSliderThumb } from "@angular/material/slider";
import { MapComponent } from "@maplibre/ngx-maplibre-gl";
import { Store } from "@ngxs/store";
import { filter, interval, Subject, switchMap } from "rxjs";
import type { Map, StyleSpecification } from "maplibre-gl";
import type { ExpressionSpecification } from "@maplibre/maplibre-gl-style-spec";

import { LayersComponent } from "../shared/map/layers.component";
import { MapOverlayComponent } from "../shared/map/map-overlay.component";
import { ZoomComponent } from "../shared/zoom.component";
import { OsmAttributionComponent } from "../shared/osm-attribution.component";
import { RoutesPathComponent } from "../shared/map/routes-path.component";
import { LocationMarkerComponent } from "../shared/map/location-marker.component";
import { ResourcesService } from "../../services/resources.service";
import { DefaultStyleService } from "../../services/default-style.service";
import { SelectedRouteService } from "../../services/selected-route.service";
import { WeatherService } from "../../services/weather.service";
import { MapService } from "../../services/map.service";
import { ToastService } from "../../services/toast.service";
import { Urls } from "../../urls";
import type { ApplicationState, WeatherMaps, WeatherMapsFrame } from "../../models";

/** How far back from the latest radar scan of the area in view the frames go, enough to see which way the rain is heading */
const RADAR_SECONDS = 30 * 60;

/** How long each frame is shown - the server lists a frame a minute, moving the rain between its radar scans */
const FRAME_MILLISECONDS = 200;

/** How long the newest frame stays before the loop starts over, so the rain of now can be read */
const HOLD_LAST_MILLISECONDS = 1500;

/** The zoom the radar values are read at, above it the map interpolates the values so the rain stays smooth, not blocky */
const RADAR_DATA_MAX_ZOOM = 8;

/** The rain's reflectivity in dBZ to its color, from drizzle to hail, transparent where it is too light to matter */
const RAIN_COLORS: ExpressionSpecification = ["interpolate", ["linear"], ["elevation"],
    7, "rgba(155,225,255,0)", 10, "rgba(155,225,255,0.75)", 20, "rgba(74,184,240,0.8)", 28, "rgba(30,120,215,0.85)",
    35, "rgba(21,80,170,0.9)", 40, "rgba(253,216,53,0.9)", 45, "rgba(255,160,0,0.92)", 50, "rgba(244,81,30,0.95)",
    55, "rgba(194,24,91,0.95)", 65, "rgba(150,0,200,0.95)"];

export type RainRadarFrameDetails = {
    key: string;
    time: string;
    tiles: string[];
};

/**
 * The rain of the last half hour around the map center, played in a loop over the base map and the user's routes, so they can
 * tell whether it is coming their way. The half hour ends at the latest radar scan of the area in view, since each region
 * scans and publishes at its own pace, and follows the map as it moves.
 */
@Component({
    selector: "rain-radar-dialog",
    templateUrl: "./rain-radar-dialog.component.html",
    host: { class: "block h-full" },
    imports: [Dir, MatDialogClose, MatIconButton, MatSlider, MatSliderThumb, MapComponent, LayersComponent, RoutesPathComponent, LocationMarkerComponent, MapOverlayComponent, ZoomComponent, OsmAttributionComponent]
})
export class RainRadarDialogComponent {
    public readonly resources = inject(ResourcesService);
    public readonly radarDataSourcesUrl = Urls.radarDataSources;

    public readonly style: StyleSpecification;
    public readonly center: [number, number];
    public readonly zoom: number;
    public readonly routesGeoJson: GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.Point>;
    public readonly frames = signal<RainRadarFrameDetails[]>([]);
    public readonly frameIndex = signal(0);
    public readonly isPlaying = signal(true);
    public readonly frame = computed(() => this.frames()[this.frameIndex()]);

    private readonly defaultStyleService = inject(DefaultStyleService);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly weatherService = inject(WeatherService);
    private readonly mapService = inject(MapService);
    private readonly toastService = inject(ToastService);
    private readonly store = inject(Store);

    private readonly mapCenters = new Subject<[number, number]>();

    private map: Map;
    private frameShownAt = 0;

    constructor() {
        const location = this.store.selectSnapshot((state: ApplicationState) => state.locationState);
        this.style = this.defaultStyleService.getStyleWithPlaceholders();
        this.center = [location.longitude, location.latitude];
        this.zoom = location.zoom;
        const routes = this.store.selectSnapshot((state: ApplicationState) => state.routes.present);
        this.routesGeoJson = {
            type: "FeatureCollection",
            features: routes.filter(route => route.state !== "Hidden").flatMap(route => this.selectedRouteService.createFeaturesForRoute(route))
        };
        this.mapCenters.pipe(switchMap(center => this.getFramesAt(center)), filter(frames => frames != null), takeUntilDestroyed())
            .subscribe(frames => this.replaceFrames(frames));
        interval(FRAME_MILLISECONDS).pipe(filter(() => this.canAdvance()), takeUntilDestroyed())
            .subscribe(() => this.displayFrame((this.frameIndex() + 1) % this.frames().length));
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
    public showFrame(index: number) {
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
    }

    public mapLoaded(map: Map) {
        this.map = map;
        this.mapService.setTransformRequest(map);
        this.mapService.addArrowToMap(map);
        this.addRadarLayers();
    }

    /** The frames of the half hour that ends at the latest radar scan at a point, the newest listed one where no radar reaches */
    private async getFramesAt([longitude, latitude]: [number, number]): Promise<RainRadarFrameDetails[] | null> {
        try {
            const [weatherMaps, latest] = await Promise.all([
                this.weatherService.getWeatherMaps(),
                this.weatherService.getRadarLatest(latitude, longitude).catch((): null => null)
            ]);
            const language = this.store.selectSnapshot((state: ApplicationState) => state.configuration.language).code;
            const past = weatherMaps.radar.past;
            const end = latest?.time ?? past[past.length - 1].time;
            return past.filter(frame => frame.time >= end - RADAR_SECONDS && frame.time <= end)
                .map(frame => this.getFrameDetails(frame, weatherMaps, language));
        } catch (ex) {
            if (this.frames().length === 0) {
                this.toastService.error(ex, this.resources.unexpectedErrorPleaseTryAgainLater);
            }
            return null;
        }
    }

    /**
     * Swaps in the frames of the area in view, keeping the layers of the frames both share. The frame on screen stays when
     * it is one of them, so the rain does not blink while the tiles of another frame load.
     */
    private replaceFrames(frames: RainRadarFrameDetails[]) {
        const current = this.frames();
        if (frames.length === current.length && frames.every((frame, index) => frame.key === current[index].key)) {
            return;
        }
        const shown = this.frame();
        const keys = new Set(frames.map(frame => frame.key));
        for (const frame of current.filter(frame => !keys.has(frame.key) && this.map?.getLayer(frame.key) != null)) {
            this.map.removeLayer(frame.key);
            this.map.removeSource(frame.key);
        }
        const shownIndex = frames.findIndex(frame => frame.key === shown?.key);
        this.frames.set(frames);
        this.frameIndex.set(shownIndex >= 0 ? shownIndex : frames.length - 1);
        this.addRadarLayers();
    }

    /**
     * Adds a layer for each frame that has none yet, once both the map and the frames are there. The tiles carry the raw
     * reflectivity, read as a DEM so the map interpolates the values themselves before coloring them, which keeps the rain
     * smooth at any zoom. ngx-maplibre's raster-dem source does not take the factors of a custom encoding, so the sources go
     * through the map.
     */
    private addRadarLayers() {
        const frames = this.frames();
        if (this.map == null || frames.length === 0) {
            return;
        }
        for (const frame of frames.filter(frame => this.map.getSource(frame.key) == null)) {
            this.map.addSource(frame.key, {
                type: "raster-dem",
                tiles: frame.tiles,
                tileSize: 512,
                maxzoom: RADAR_DATA_MAX_ZOOM,
                encoding: "custom",
                redFactor: 0.5,
                greenFactor: 0,
                blueFactor: 0,
                baseShift: 32
            });
            this.map.addLayer({
                id: frame.key,
                type: "color-relief",
                source: frame.key,
                paint: {
                    "color-relief-color": RAIN_COLORS,
                    "color-relief-opacity": 0,
                    "color-relief-opacity-transition": { duration: 0, delay: 0 }
                }
            }, this.resources.endOfOverlaysDrapedLayers);
        }
        this.displayFrame(this.frameIndex());
    }

    /**
     * Swaps the frames in one go, which is why the layers have no opacity transition - two half faded frames would show
     * lighter rain and flash on every frame.
     */
    private displayFrame(index: number) {
        const previous = this.frames()[this.frameIndex()];
        const next = this.frames()[index];
        this.frameIndex.set(index);
        this.frameShownAt = Date.now();
        if (this.map?.getLayer(next.key) == null) {
            return;
        }
        this.map.setPaintProperty(next.key, "color-relief-opacity", 1);
        if (previous !== next) {
            this.map.setPaintProperty(previous.key, "color-relief-opacity", 0);
        }
    }

    /**
     * Waits for the tiles of the next frame only, or the timeline would run ahead of the rain it shows, and holds the
     * newest frame a little longer. Waiting for every frame's tiles froze the animation on each zoom.
     */
    private canAdvance(): boolean {
        const frames = this.frames();
        if (frames.length === 0) {
            return false;
        }
        const next = frames[(this.frameIndex() + 1) % frames.length];
        if (!this.isPlaying() || this.map?.getSource(next.key) == null || !this.map.isSourceLoaded(next.key)) {
            return false;
        }
        return this.frameIndex() !== frames.length - 1 || Date.now() - this.frameShownAt >= HOLD_LAST_MILLISECONDS;
    }

    /** The raw reflectivity tiles of a frame, smoothed to the resolution of its radar */
    private getFrameDetails(frame: WeatherMapsFrame, weatherMaps: WeatherMaps, language: string): RainRadarFrameDetails {
        return {
            key: `rain-radar-${frame.time}`,
            time: new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" }).format(new Date(frame.time * 1000)),
            tiles: [`${weatherMaps.host}${frame.path}/512/{z}/{x}/{y}/255/1_0.png`]
        };
    }
}
