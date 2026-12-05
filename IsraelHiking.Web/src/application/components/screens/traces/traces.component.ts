import { Component, HostListener, DestroyRef, OnInit, ViewEncapsulation, inject, signal } from "@angular/core";
import { Router } from "@angular/router";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Dir } from "@angular/cdk/bidi";
import { MatFormField } from "@angular/material/form-field";
import { MatSelect } from "@angular/material/select";
import { MatOption } from "@angular/material/core";
import { MatMenu, MatMenuItem, MatMenuTrigger } from "@angular/material/menu";
import { ClusterPointDirective, GeoJSONSourceComponent, LayerComponent, MapComponent, MarkerComponent, MarkersForClustersComponent, PointDirective, PopupComponent } from "@maplibre/ngx-maplibre-gl";
import { MatButton, MatAnchor, MatIconButton } from "@angular/material/button";
import { DatePipe, NgClass } from "@angular/common";
import { MatProgressSpinner } from "@angular/material/progress-spinner";
import { MatButtonToggle, MatButtonToggleGroup } from "@angular/material/button-toggle";
import { MatDialog } from "@angular/material/dialog";
import { FormsModule } from "@angular/forms";
import { MatToolbar } from "@angular/material/toolbar";
import { orderBy } from "lodash-es";
import { Store } from "@ngxs/store";
import type { Immutable } from "immer";
import type { StyleSpecification, Map } from "maplibre-gl";

import { ListSearchComponent } from "../../shared/list-search.component";
import { MainMenuComponent } from "../../shared/main-menu.component";
import { TraceThumbnailComponent } from "./trace-thumbnail.component";
import { LayersComponent } from "../../shared/map/layers.component";
import { RoutesPathComponent } from "../../shared/map/routes-path.component";
import { MissingPartOverlayComponent } from "./missing-part-overlay.component";
import { EditTraceDialogComponent } from "../../dialogs/edit-trace-dialog.component";
import { OsmAttributionComponent } from "../../shared/osm-attribution.component";
import { HighlightedTextComponent } from "../../shared/highlighted-text.component";
import { ZoomComponent } from "../../shared/zoom.component";
import { MapOverlayComponent } from "../../shared/map/map-overlay.component";
import { BottomSheetComponent } from "../../shared/bottom-sheet.component";
import { BottomSheetHeaderComponent } from "../../shared/bottom-sheet-header.component";
import { ActionButtonComponent } from "../../shared/action-button.component";
import { ScrollToDirective } from "../../../directives/scroll-to.directive";
import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { ResourcesService } from "../../../services/resources.service";
import { FileService } from "../../../services/file.service";
import { OsmAddressesService } from "../../../services/osm-addresses.service";
import { MapService } from "../../../services/map.service";
import { ToastService } from "../../../services/toast.service";
import { TracesService } from "../../../services/traces.service";
import { RunningContextService } from "../../../services/running-context.service";
import { SpatialHelper } from "../../../services/spatial.helper";
import { DataContainerService } from "../../../services/data-container.service";
import { RouteStrings } from "../../../services/hash.service";
import { DefaultStyleService } from "../../../services/default-style.service";
import { SelectedRouteService } from "../../../services/selected-route.service";
import { AnalyticsService } from "../../../services/analytics.service";
import { isDeleteKey, isTypingInTextField, SHORTCUT_ANALYTICS_CATEGORY } from "../../../services/keyboard-shortcuts";
import type { ApplicationState, LatLngAltTime, Trace, TraceVisibility } from "../../../models";

@Component({
    selector: "traces",
    templateUrl: "./traces.component.html",
    styleUrls: ["./traces.component.scss"],
    encapsulation: ViewEncapsulation.None,
    imports: [Dir, MatButton, MatAnchor, MatIconButton, AnalyticsDirective, TraceThumbnailComponent, MatProgressSpinner, DatePipe, MatMenu, MatMenuTrigger, MatMenuItem, MapComponent, PopupComponent, LayersComponent, RoutesPathComponent, MarkersForClustersComponent, GeoJSONSourceComponent, ClusterPointDirective, PointDirective, MarkerComponent, MissingPartOverlayComponent, LayerComponent, GeoJSONSourceComponent, MatButtonToggle, MatButtonToggleGroup, FormsModule, OsmAttributionComponent, MapOverlayComponent, ZoomComponent, NgClass, HighlightedTextComponent, BottomSheetComponent, BottomSheetHeaderComponent, ActionButtonComponent, MatFormField, MatSelect, MatOption, MatToolbar, ListSearchComponent, MainMenuComponent]
})
export class TracesComponent implements OnInit {

    public readonly showMap = signal(false);
    public readonly sortBy = signal<"timeStamp" | "name">("timeStamp");
    private readonly sortDirection = signal<"asc" | "desc">("desc");
    public readonly mapStyle: StyleSpecification;
    public readonly filteredTraces = signal<Immutable<Trace[]>>([]);
    public readonly searchTerm = signal("");
    public readonly loading = signal(false);
    public readonly selectedTrace = signal<Immutable<Trace> | undefined>(undefined);
    public readonly tracesGeoJson = signal<GeoJSON.FeatureCollection<GeoJSON.Point> | undefined>({
        type: "FeatureCollection",
        features: []
    });
    public readonly selectedTraceGeoJson = signal<GeoJSON.FeatureCollection | undefined>({
        type: "FeatureCollection",
        features: []
    });
    public readonly selectedFeature = signal<GeoJSON.Feature<GeoJSON.LineString>>(null);
    public readonly missingCoordinates = signal<LatLngAltTime>(null);
    public readonly missingParts = signal<GeoJSON.FeatureCollection<GeoJSON.LineString>>({
        type: "FeatureCollection",
        features: []
    });
    public readonly selectedFeatureSource = signal<GeoJSON.FeatureCollection<GeoJSON.LineString>>({
        type: "FeatureCollection",
        features: []
    });

    public readonly resources = inject(ResourcesService);

    private readonly fileService = inject(FileService);
    private readonly mapService = inject(MapService);
    private readonly toastService = inject(ToastService);
    private readonly osmAddressesService = inject(OsmAddressesService);
    private readonly tracesService = inject(TracesService);
    private readonly runningContextService = inject(RunningContextService);
    private readonly dataContainerService = inject(DataContainerService);
    private readonly defaultStyleService = inject(DefaultStyleService);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly router = inject(Router);
    private readonly store = inject(Store);
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialog = inject(MatDialog);
    private readonly analyticsService = inject(AnalyticsService);

    constructor() {
        this.mapStyle = this.defaultStyleService.getStyleWithPlaceholders();
        const location = this.store.selectSnapshot((s: ApplicationState) => s.locationState);
        this.mapStyle.zoom = location.zoom;
        this.mapStyle.center = [location.longitude, location.latitude];
        this.store.select((state: ApplicationState) => state.tracesState.traces).pipe(takeUntilDestroyed()).subscribe(() => {
            if (!this.loading()) {
                this.runFilter();
            }
        });
        this.destroyRef.onDestroy(() => {
            this.mapService.unsetMap();
        });
    }

    public async ngOnInit() {
        this.loading.set(true);
        await this.tracesService.syncTraces();
        this.loading.set(false);
        this.runFilter();
    }

    public mapLoaded(map: Map) {
        this.mapService.setMap(map);
        this.mapService.addArrowToMap(map);
    }

    public onSortChange() {
        this.runFilter();
    }

    public onSortDirectionChange() {
        this.sortDirection.set(this.sortDirection() === "asc" ? "desc" : "asc");
        this.runFilter();
    }

    public async addTraceToRoutes(shallowTrace: Immutable<Trace>) {
        const trace = await this.tracesService.getTraceById(shallowTrace.id);
        if (trace.dataContainer.routes.length === 1) {
            trace.dataContainer.routes[0].name = this.getTraceDisplayName(trace) || trace.name;
            trace.dataContainer.routes[0].description = trace.name;
        }
        this.router.navigate([RouteStrings.MAP]);
        // This is to let the route change to the map so that the relevant map will be used for fit bounds.
        await new Promise((resolve) => setTimeout(resolve, 100));
        this.dataContainerService.setData(trace.dataContainer, true, 100);
    }

    public editTrace(shallowTrace: Immutable<Trace>) {
        this.dialog.open<EditTraceDialogComponent, Immutable<Trace>>(EditTraceDialogComponent, {
            data: shallowTrace
        });
    }

    public deleteTrace(shallowTrace: Immutable<Trace>) {
        const message = `${this.resources.deletionOf} ${this.getTraceDisplayName(shallowTrace)}, ${this.resources.areYouSure}`;
        this.toastService.confirm({
            message,
            type: "YesNo",
            confirmAction: () => {
                this.tracesService.deleteTrace(shallowTrace);
            }
        });
    }

    public editInOsm(shallowTrace: Immutable<Trace>) {
        window.open(this.osmAddressesService.getEditOsmGpxAddress(shallowTrace.id));
    }

    public async findUnmappedRoutes(shallowTrace: Immutable<Trace>): Promise<void> {
        try {
            this.toastService.info(this.resources.thisMightTakeAWhile);
            const geoJson = await this.tracesService.getMissingParts(shallowTrace.id);
            if (geoJson.features.length === 0) {
                this.toastService.confirm({ message: this.resources.noUnmappedRoutes, type: "Ok" });
                this.missingParts.set({
                    type: "FeatureCollection",
                    features: []
                });
                return;
            }
            this.missingParts.set(geoJson);
            this.showMap.set(true);
            const bounds = SpatialHelper.getBoundsForFeatureCollection(geoJson);
            this.mapService.fitBounds(bounds);
        } catch (ex) {
            this.toastService.error(ex, this.resources.unexpectedErrorPleaseTryAgainLater);
        }
    }

    public async uploadToOsm(e: Event) {
        const files = this.fileService.getFilesFromEvent(e);
        if (files.length !== 1) {
            return;
        }
        const file = files[0];
        try {
            await this.tracesService.uploadTrace(file);
            this.toastService.success(this.resources.fileUploadedSuccessfullyItWillTakeTime);
            this.tracesService.syncTraces();
        } catch (ex) {
            this.toastService.error(ex, this.resources.unableToUploadFile);
        }
    }

    public onSearchTermChange(searchTerm: string) {
        this.searchTerm.set(searchTerm);
        if (!this.loading()) {
            this.runFilter();
        }
    }

    private runFilter() {
        const searchTerm = this.searchTerm();
        const traces = this.store.selectSnapshot((s: ApplicationState) => s.tracesState).traces;
        this.filteredTraces.set(orderBy(traces.filter((t) => this.findInTrace(t, searchTerm)), [this.sortBy()], [this.sortDirection()]));
        this.tracesGeoJson.set({
            type: "FeatureCollection",
            features: this.filteredTraces().map(t => ({
                type: "Feature",
                geometry: {
                    type: "Point",
                    coordinates: [t.start.lng, t.start.lat]
                },
                properties: {
                    id: t.id,
                    name: this.getTraceDisplayName(t),
                    description: t.description,
                    timeStamp: t.timeStamp
                }
            }))
        });
    }

    private findInTrace(trace: Immutable<Trace>, searchTerm: string) {
        if (!searchTerm) {
            return true;
        }
        const lowerSearchTerm = searchTerm.toLowerCase();
        if ((trace.description || "").toLowerCase().includes(lowerSearchTerm)) {
            return true;
        }
        if ((trace.name || "").toLowerCase().includes(lowerSearchTerm)) {
            return true;
        }
        if ((trace.id || 0).toString().toLowerCase().includes(lowerSearchTerm)) {
            return true;
        }
        if ((trace.tagsString || "").toLowerCase().includes(lowerSearchTerm)) {
            return true;
        }
        if ((new Date(trace.timeStamp).toISOString() || "").toLowerCase().includes(lowerSearchTerm)) {
            return true;
        }
        return false;
    }

    public isMobile(): boolean {
        return this.runningContextService.isMobile;
    }

    public canUploadToOsm(shallowTrace: Immutable<Trace>): boolean {
        return shallowTrace.visibility === "local";
    }

    public async uploadRecordingToOsm(trace: Immutable<Trace>) {
        const route = trace.dataContainer.routes[0];
        try {
            await this.tracesService.uploadRouteAsTrace(route);
            await this.tracesService.deleteTrace(trace);
            await this.tracesService.syncTraces();
            this.toastService.info(this.resources.fileUploadedSuccessfullyItWillTakeTime);
        } catch (ex) {
            this.toastService.error(ex, this.resources.unableToUploadFile);
        }
    }

    public getTraceDisplayName(trace: Immutable<Trace>) {
        return (trace.visibility === "local") ? trace.name : trace.description;
    }

    public getVisibilityTranslation(visibility: TraceVisibility) {
        switch (visibility) {
            case "private":
            case "trackable":
                return this.resources.private;
            case "public":
            case "identifiable":
                return this.resources.public;
            case "local":
                return this.resources.local;
            default:
                throw new Error(`invalid visibility value: ${visibility}`);
        }
    }

    public async moveToTrace(traceId: string) {
        this.showMap.set(true);
        const fullTrace = await this.tracesService.getTraceById(traceId);
        this.selectedTrace.set(fullTrace);
        const features: GeoJSON.Feature[] = [];
        for (const route of fullTrace.dataContainer.routes) {
            route.color = "magenta";
            route.weight = 10;
            route.opacity = 0.7;
            features.push(...this.selectedRouteService.createFeaturesForRoute(route));
        }
        this.selectedTraceGeoJson.set({ type: "FeatureCollection", features });
        const bounds = SpatialHelper.getBoundsForFeatureCollection(this.selectedTraceGeoJson());
        this.mapService.fitBounds(bounds, 100, { top: 100, left: 50, bottom: window.innerHeight / 2, right: 50 });
    }

    public onStartPointClick(traceId: string, event?: Event) {
        event?.stopPropagation();
        if (this.selectedTrace()?.id === traceId) {
            this.selectedTrace.set(null);
            this.selectedTraceGeoJson.set({ type: "FeatureCollection", features: [] });
            return;
        }
        this.moveToTrace(traceId);
        ScrollToDirective.scrollTo(`trace-${traceId}`, 60);
    }

    public async expandCluster(feature: GeoJSON.Feature<GeoJSON.Point>, event: Event, source: GeoJSONSourceComponent) {
        event.stopPropagation();
        const zoom = await source.getClusterExpansionZoom(feature.properties.cluster_id);
        this.mapService.flyTo({ lat: feature.geometry.coordinates[1], lng: feature.geometry.coordinates[0] }, zoom);
    }

    public getLatLngLikeForFeature(feautre: GeoJSON.Feature<GeoJSON.LineString>): GeoJSON.Position {
        return feautre.geometry.coordinates[0];
    }

    public setSelectedFeature(feature: GeoJSON.Feature<GeoJSON.LineString>, event: Event) {
        this.selectedFeature.set(feature);
        const coordinates = this.getLatLngLikeForFeature(this.selectedFeature());
        this.missingCoordinates.set({ lat: coordinates[1], lng: coordinates[0] });
        this.selectedFeatureSource.set({
            type: "FeatureCollection",
            features: [this.selectedFeature()]
        });
        event.stopPropagation();
    }

    public updateSelectedFeature(feature: GeoJSON.Feature<GeoJSON.LineString>) {
        const previousFeature = this.selectedFeature();
        this.missingParts.update(missingParts => ({
            ...missingParts,
            features: missingParts.features.map(f => f === previousFeature ? feature : f)
        }));
        this.selectedFeature.set(feature);
        this.selectedFeatureSource.set({
            type: "FeatureCollection",
            features: [feature]
        });
    }

    public removeMissingPart() {
        this.missingParts.set({
            type: "FeatureCollection",
            features: this.missingParts().features.filter(f => f !== this.selectedFeature())
        });
        this.clearSelection();
    }

    @HostListener("window:keydown", ["$event"])
    public onMissingPartShortcutKeys(event: KeyboardEvent): void {
        if (isTypingInTextField(event)) {
            return;
        }
        const shortcutName = this.handleMissingPartShortcut(event);
        if (shortcutName == null) {
            return;
        }
        this.analyticsService.trackEvent(SHORTCUT_ANALYTICS_CATEGORY, shortcutName);
        event.preventDefault();
    }

    private handleMissingPartShortcut(event: KeyboardEvent): string | null {
        if (this.missingCoordinates() == null) {
            return null;
        }
        if (event.key === "Escape") {
            this.clearSelection();
            return "Close missing part popup";
        }
        if (isDeleteKey(event)) {
            this.removeMissingPart();
            return "Delete missing part";
        }
        return null;
    }

    public clearSelection() {
        this.selectedFeature.set(null);
        this.missingCoordinates.set(null);
        this.selectedFeatureSource.set({
            type: "FeatureCollection",
            features: []
        });
    }
}
