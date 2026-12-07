import { Component, computed, DestroyRef, inject, signal } from "@angular/core";
import { Dir } from "@angular/cdk/bidi";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { MatIconButton } from "@angular/material/button";
import { MatDialog, MatDialogClose } from "@angular/material/dialog";
import { MatSlider, MatSliderThumb } from "@angular/material/slider";
import { LayerComponent, MapComponent, RasterSourceComponent } from "@maplibre/ngx-maplibre-gl";
import { Store } from "@ngxs/store";
import { filter, interval } from "rxjs";
import type { Map, StyleSpecification } from "maplibre-gl";

import { LayersComponent } from "../shared/map/layers.component";
import { RoutesPathComponent } from "../shared/map/routes-path.component";
import { ResourcesService } from "../../services/resources.service";
import { DefaultStyleService } from "../../services/default-style.service";
import { SelectedRouteService } from "../../services/selected-route.service";
import { WeatherService } from "../../services/weather.service";
import { MapService } from "../../services/map.service";
import { ToastService } from "../../services/toast.service";
import type { ApplicationState, WeatherMaps, WeatherMapsFrame } from "../../models";

/** How far back the radar images go, enough to see which way the rain is heading */
const RADAR_SECONDS = 30 * 60;

const FRAME_MILLISECONDS = 1000;

/** How long a frame fades into the next one, so the rain seems to move rather than jump, short enough to then rest on it */
const FADE_MILLISECONDS = 400;

/** The highest zoom RainViewer serves radar tiles for without a subscription, the map scales them up from there */
const RADAR_MAX_ZOOM = 7;

export type RainRadarFrameDetails = {
    key: string;
    time: string;
    tiles: string[];
};

/**
 * The rain of the last half hour around the map center, played in a loop over the base map and the user's routes, so they can
 * tell whether it is coming their way.
 */
@Component({
    selector: "rain-radar-dialog",
    templateUrl: "./rain-radar-dialog.component.html",
    host: { class: "block h-full" },
    imports: [Dir, MatDialogClose, MatIconButton, MatSlider, MatSliderThumb, MapComponent, LayersComponent, RasterSourceComponent, LayerComponent, RoutesPathComponent]
})
export class RainRadarDialogComponent {
    public readonly resources = inject(ResourcesService);

    public readonly radarMaxZoom = RADAR_MAX_ZOOM;
    public readonly fadeMilliseconds = FADE_MILLISECONDS;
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
    private readonly destroyRef = inject(DestroyRef);

    private map: Map;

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
        this.loadFrames();
    }

    /** Covers the whole screen, lifting the height limit and the rounded corners material gives a dialog */
    public static openDialog(matDialog: MatDialog) {
        matDialog.open(RainRadarDialogComponent, {
            width: "100vw",
            maxWidth: "100vw",
            height: "100dvh",
            maxHeight: "100dvh",
            panelClass: ["[&_.mat-mdc-dialog-container]:max-h-none!", "[&_.mat-mdc-dialog-surface]:rounded-none!"]
        });
    }

    public togglePlaying() {
        this.isPlaying.update(isPlaying => !isPlaying);
    }

    /** Shows the frame the user dragged the timeline to, and stays on it */
    public showFrame(index: number) {
        this.isPlaying.set(false);
        this.frameIndex.set(index);
    }

    public mapLoaded(map: Map) {
        this.map = map;
        this.mapService.setTransformRequest(map);
        this.mapService.addArrowToMap(map);
    }

    private async loadFrames() {
        try {
            const weatherMaps = await this.weatherService.getWeatherMaps();
            const language = this.store.selectSnapshot((state: ApplicationState) => state.configuration.language).code;
            const past = weatherMaps.radar.past;
            const since = past[past.length - 1].time - RADAR_SECONDS;
            this.frames.set(past.filter(frame => frame.time >= since).map(frame => this.getFrameDetails(frame, weatherMaps, language)));
            interval(FRAME_MILLISECONDS).pipe(filter(() => this.canAdvance()), takeUntilDestroyed(this.destroyRef))
                .subscribe(() => this.frameIndex.update(index => (index + 1) % this.frames().length));
        } catch (ex) {
            this.toastService.error(ex, this.resources.unexpectedErrorPleaseTryAgainLater);
        }
    }

    /** Waits for the tiles of every frame on the screen, or the timeline would run ahead of the rain it shows */
    private canAdvance(): boolean {
        return this.isPlaying() && this.map?.areTilesLoaded();
    }

    /** RainViewer's tiles of a frame, in its blue color scheme with smoothed edges and snow told apart from rain */
    private getFrameDetails(frame: WeatherMapsFrame, weatherMaps: WeatherMaps, language: string): RainRadarFrameDetails {
        return {
            key: `rain-radar-${frame.time}`,
            time: new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" }).format(new Date(frame.time * 1000)),
            tiles: [`${weatherMaps.host}${frame.path}/512/{z}/{x}/{y}/2/1_1.png`]
        };
    }
}
