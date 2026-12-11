import { Component, HostListener, ViewEncapsulation, inject, DestroyRef, signal, computed } from "@angular/core";
import { BreakpointObserver } from "@angular/cdk/layout";
import { NgStyle } from "@angular/common";
import { MatSidenavContainer, MatSidenav } from "@angular/material/sidenav";
import { MapComponent } from "@maplibre/ngx-maplibre-gl";
import { NgProgressbar } from "ngx-progressbar";
import { NgProgressHttp } from "ngx-progressbar/http";
import { Router } from "@angular/router";
import { Store } from "@ngxs/store";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { map } from "rxjs";
import type { StyleSpecification, Map, RasterDEMSourceSpecification } from "maplibre-gl";

import { LayersComponent } from "../../shared/map/layers.component";
import { RoutesComponent } from "./routes.component";
import { MapOverlayComponent } from "../../shared/map/map-overlay.component";
import { ScaleBarComponent } from "./scale-bar.component";
import { RecordedRouteComponent } from "./recorded-route.component";
import { SearchComponent } from "../../shared/search/search.component";
import { MainMenuComponent } from "../../shared/main-menu.component";
import { ZoomComponent } from "../../shared/zoom.component";
import { LocationComponent } from "./location.component";
import { DrawingComponent } from "./drawing.component";
import { RouteStatisticsComponent } from "./route-statistics.component";
import { CenterMeComponent } from "./center-me.component";
import { MapeakLinkComponent } from "./mapeak-link.component";
import { PublicPoisComponent } from "./public-pois.component";
import { LayersButtonComponent } from "./layers-button.component";
import { NearbyButtonComponent } from "./nearby-button.component";
import { OsmAttributionComponent } from "../../shared/osm-attribution.component";
import { LayersSidebarComponent } from "./sidebar/layers/layers-sidebar.component";
import { PublicPoiSidebarComponent } from "./sidebar/publicpoi/public-poi-sidebar.component";
import { WeatherSidebarComponent } from "./sidebar/weather/weather-sidebar.component";
import { NearbySidebarComponent } from "./sidebar/nearby/nearby-sidebar.component";
import { WeatherButtonComponent } from "./weather-button.component";
import { PrivateRoutesSidebarComponent } from "./sidebar/privateroutes/private-routes-sidebar.component";
import { BottomSheetComponent } from "../../shared/bottom-sheet.component";
import { MapeakTitleService } from "../../../services/mapeak-title.service";
import { ResourcesService } from "../../../services/resources.service";
import { MapService } from "../../../services/map.service";
import { RunningContextService } from "../../../services/running-context.service";
import { DefaultStyleService } from "../../../services/default-style.service";
import { SidebarService } from "../../../services/sidebar.service";
import { isTypingInTextField, isMapPopupOpen, SHORTCUT_ANALYTICS_CATEGORY } from "../../../services/keyboard-shortcuts";
import { AnalyticsService } from "../../../services/analytics.service";
import { MatDialog } from "@angular/material/dialog";
import { MatToolbar } from "@angular/material/toolbar";
import { RouteStrings } from "../../../services/hash.service";
import type { ApplicationState, LocationState, SearchResultsPointOfInterest } from "../../../models";

@Component({
    selector: "main-map",
    templateUrl: "./main-map.component.html",
    styleUrls: ["./main-map.component.scss"],
    encapsulation: ViewEncapsulation.None,
    imports: [NgProgressbar, NgProgressHttp, NgStyle, MapComponent, MapOverlayComponent, ScaleBarComponent, LayersComponent, PublicPoisComponent, RoutesComponent, RecordedRouteComponent, ZoomComponent, LocationComponent, DrawingComponent, RouteStatisticsComponent, CenterMeComponent, MapeakLinkComponent, LayersButtonComponent, NearbyButtonComponent, OsmAttributionComponent, MatSidenavContainer, MatSidenav, LayersSidebarComponent, PublicPoiSidebarComponent, PrivateRoutesSidebarComponent, WeatherSidebarComponent, NearbySidebarComponent, WeatherButtonComponent, BottomSheetComponent, MatToolbar, SearchComponent, MainMenuComponent]
})
export class MainMapComponent {

    public readonly sidenavVisible = signal(false);
    public readonly sidenavViewName = signal("");
    /** A narrow screen shows a point's details, the layers, the weather and the places nearby in a sheet at the bottom instead of the side drawer. */
    public readonly isNarrowScreen = toSignal(inject(BreakpointObserver).observe("(max-width: 550px)")
        .pipe(map(state => state.matches)), { initialValue: false });
    public readonly sheetViewName = computed(() =>
        this.isNarrowScreen() && this.sidenavVisible() && ["public-poi", "layers", "weather", "nearby"].includes(this.sidenavViewName())
            ? this.sidenavViewName()
            : "");
    public readonly location: LocationState;
    public readonly initialStyle: StyleSpecification;

    public readonly resources = inject(ResourcesService);

    private readonly titleService = inject(MapeakTitleService);
    private readonly mapService = inject(MapService);
    private readonly runningContextService = inject(RunningContextService);
    private readonly defaultStyleService = inject(DefaultStyleService);
    private readonly sidebarService = inject(SidebarService);
    private readonly store = inject(Store);
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);
    private readonly analyticsService = inject(AnalyticsService);
    private readonly matDialog = inject(MatDialog);


    private map: Map;
    private isTerrainOn = false;

    constructor() {
        this.location = this.store.selectSnapshot((s: ApplicationState) => s.locationState);
        this.initialStyle = this.defaultStyleService.getStyleWithPlaceholders();
        this.titleService.clear();
        this.destroyRef.onDestroy(() => {
            this.sidebarService.hide();
            this.mapService.unsetMap();
            this.map = null;
        });
        this.sidebarService.sideBarStateChanged.pipe(takeUntilDestroyed()).subscribe(() => {
            this.sidenavViewName.set(this.sidebarService.viewName);
            this.sidenavVisible.set(this.sidebarService.isSidebarOpen());
        });
        this.sidenavViewName.set(this.sidebarService.viewName);
        this.sidenavVisible.set(this.sidebarService.isSidebarOpen());
    }

    public closeSidebar() {
        this.sidebarService.hide();
    }

    @HostListener("window:keydown", ["$event"])
    public onSidebarShortcutKeys(event: KeyboardEvent): void {
        if (isTypingInTextField(event)) {
            return;
        }
        const shortcutName = this.closeSidebarOnEscape(event);
        if (shortcutName == null) {
            return;
        }
        this.analyticsService.trackEvent(SHORTCUT_ANALYTICS_CATEGORY, shortcutName);
        event.preventDefault();
    }

    private closeSidebarOnEscape(event: KeyboardEvent): string | null {
        if (event.key !== "Escape" || !this.sidebarService.isSidebarOpen()) {
            return null;
        }
        if (isMapPopupOpen() || this.matDialog.openDialogs.length > 0) {
            return null;
        }
        this.sidebarService.hide();
        return "Close sidebar";
    }

    public mapLoaded(map: Map) {
        this.map = map;
        this.mapService.setMap(this.map);
        this.mapService.addArrowToMap(this.map);
        this.map.doubleClickZoom.enable();
    }

    public isMobile() {
        return this.runningContextService.isMobile;
    }

    public openSearchResult(result: SearchResultsPointOfInterest) {
        this.router.navigate([RouteStrings.ROUTE_POI, result.source, result.id]);
    }

    public isIFrame() {
        return this.runningContextService.isIFrame;
    }

    public isApp() {
        return this.runningContextService.isCapacitor;
    }

    public pitchChanged() {
        if (!this.map) {
            return;
        }
        const pitch = this.map.getPitch();
        if (pitch <= 10 && !this.isTerrainOn) {
            // Terrain is off and pitch is low, nothing to do.
            return;
        }

        if (pitch > 10 && this.isTerrainOn) {
            // Terrain is on and pitch is high, nothing to do.
            return;
        }

        if (pitch <= 10 && this.isTerrainOn) {
            // Terrain is on and pitch is low, turning off.
            this.isTerrainOn = false;
            this.map.setTerrain(null);
            return;
        }

        // Terrain is off and pitch is high, turning on.
        this.isTerrainOn = true;
        const source: RasterDEMSourceSpecification = {
            type: "raster-dem",
            tiles: ["https://mapeak.com/vector/data/raster-dem/{z}/{x}/{y}.webp"],
            minzoom: 7,
            maxzoom: 11,
            tileSize: 512,
            encoding: "terrarium"
        };
        const currentSourceTerrain = this.map.getSource("terrain");
        if (!currentSourceTerrain) {
            this.map.addSource("terrain", source);
        } else if (currentSourceTerrain && currentSourceTerrain.serialize().url !== source.url) {
            this.map.removeSource("terrain");
            this.map.addSource("terrain", source);
        }
        this.map.setTerrain({ source: "terrain", exaggeration: 2 });
    }
}
