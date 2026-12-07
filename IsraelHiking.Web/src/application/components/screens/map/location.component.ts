import { Component, inject, signal, computed } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { MatIconButton, MatMiniFabButton } from "@angular/material/button";
import { MatTooltip } from "@angular/material/tooltip";

import { MatProgressSpinner } from "@angular/material/progress-spinner";
import { MapComponent, SourceDirective, GeoJSONSourceComponent, LayerComponent, PopupComponent } from "@maplibre/ngx-maplibre-gl";
import { Store } from "@ngxs/store";
import { BatteryOptimization } from "@capawesome-team/capacitor-android-battery-optimization";

import { GpsLocationOverlayComponent } from "./overlays/gps-location-overlay.component";
import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { ResourcesService } from "../../../services/resources.service";
import { ToastService } from "../../../services/toast.service";
import { SelectedRouteService } from "../../../services/selected-route.service";
import { SpatialHelper } from "../../../services/spatial.helper";
import { RecordedRouteService } from "../../../services/recorded-route.service";
import { CENTER_ANIMATION_DURATION_MILLISECONDS, LocationService } from "../../../services/location.service";
import { MapService } from "../../../services/map.service";
import { RunningContextService } from "../../../services/running-context.service";
import { ToggleDistanceAction, SetFollowingPausedAction, SetFollowingAction } from "../../../reducers/in-memory.reducer";
import { StopShowingBatteryConfirmationAction, ToggleKeepNorthUpAction } from "../../../reducers/configuration.reducer";
import { ChangeRouteStateAction } from "../../../reducers/routes.reducer";
import { ToggleAddRecordingPoiAction } from "../../../reducers/recorded-route.reducer";
import type { LatLngAltTime, ApplicationState } from "../../../models";

@Component({
    selector: "location",
    templateUrl: "./location.component.html",
    styleUrls: ["./location.component.scss"],
    imports: [MatMiniFabButton, MatIconButton, AnalyticsDirective, MatTooltip, MatProgressSpinner, SourceDirective, GeoJSONSourceComponent, LayerComponent, PopupComponent, GpsLocationOverlayComponent]
})
export class LocationComponent {
    public readonly locationFeatures = signal<GeoJSON.FeatureCollection<GeoJSON.Geometry>>({ type: "FeatureCollection", features: [] });
    public readonly distanceFeatures = signal<GeoJSON.FeatureCollection<GeoJSON.Geometry>>({ type: "FeatureCollection", features: [] });
    public readonly locationLatLng = signal<LatLngAltTime>(null);
    public readonly showDistance = signal(false);
    private readonly bearing = signal(0);

    public readonly resources = inject(ResourcesService);
    private readonly toastService = inject(ToastService);
    private readonly locationService = inject(LocationService);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly recordedRouteService = inject(RecordedRouteService);
    private readonly mapService = inject(MapService);
    private readonly runningContextService = inject(RunningContextService);
    private readonly store = inject(Store);
    private readonly gpsState = this.store.selectSignal((s: ApplicationState) => s.gpsState);
    private readonly recordedRouteState = this.store.selectSignal((s: ApplicationState) => s.recordedRouteState);
    private readonly mapComponent = inject(MapComponent);

    public readonly isKeepNorthUp = this.store.selectSignal((s: ApplicationState) => s.configuration.isKeepNorthUp);

    public readonly getRotationAngle = computed(() => `rotate(${-this.bearing()}deg)`);

    public readonly isDisabled = computed(() => this.gpsState().tracking === "disabled");

    public readonly isActive = computed(() => this.gpsState().tracking === "tracking");

    public readonly isLoading = computed(() => this.gpsState().tracking === "searching");

    public readonly isAddingRecordingPoi = computed(() => this.recordedRouteState().isAddingPoi);

    constructor() {
        this.clearLocationFeatureCollection();

        this.locationService.changed.pipe(takeUntilDestroyed()).subscribe(location => {
            if (location == null) {
                this.clearLocationFeatureCollection();
                return;
            }
            this.updateLocationFeatureCollection(location.center, location.accuracy, location.bearing);
        });

        this.store.select((state: ApplicationState) => state.inMemoryState.distance).pipe(takeUntilDestroyed()).subscribe(distance => {
            this.showDistance.set(distance);
            this.updateDistanceFeatureCollection();
        });

        this.mapComponent.mapLoad.subscribe(async () => {
            const fullUrl = this.mapService.getFullUrl("content/gps-arrow.png");
            const image = await this.mapComponent.mapInstance.loadImage(fullUrl);
            this.mapComponent.mapInstance.addImage("gps-arrow", image.data);
            this.bearing.set(this.mapComponent.mapInstance.getBearing());
            this.mapComponent.mapInstance.on("rotate", () => {
                this.bearing.set(this.mapComponent.mapInstance.getBearing());
            });
            this.mapComponent.mapInstance.on("move", () => {
                this.updateDistanceFeatureCollection();
            });

            this.mapComponent.mapInstance.on("resize", () => {
                if (this.locationService.isFollowing() && this.locationService.getLocationCenter() != null) {
                    this.mapComponent.mapInstance.setCenter(this.locationService.getLocationCenter());
                }
            });
        });
    }

    public isFollowingLocation(): boolean {
        return this.locationService.isFollowing();
    }

    public openLocationPopup() {
        if (this.locationLatLng() != null) {
            this.locationLatLng.set(null);
            return;
        }
        const selectedRoute = this.selectedRouteService.getSelectedRoute();
        if (selectedRoute != null && selectedRoute.state === "Route") {
            return;
        }
        const center = this.locationService.getLocationCenter();
        if (center !== null) {
            this.locationLatLng.set(center);
        }
    }

    public toggleKeepNorthUp() {
        this.store.dispatch(new ToggleKeepNorthUpAction());
        if (this.isKeepNorthUp()) {
            this.mapComponent.mapInstance.rotateTo(0);
        }
    }

    public toggleTracking() {
        if (this.isLoading()) {
            this.locationService.disable();
            return;
        }
        if (this.isDisabled()) {
            this.locationService.enable();
            return;
        }
        // is active must be true
        if (this.selectedRouteService.isEditingRoute()) {
            // Following can't be turned on while editing, so the button can only center the map once.
            this.locationService.moveMapToGpsPosition(CENTER_ANIMATION_DURATION_MILLISECONDS);
            this.toastService.warning(this.resources.trackingIsDisabledWhileEditing);
            return;
        }
        if (!this.isFollowingLocation()) {
            this.store.dispatch(new SetFollowingAction(true));
            this.store.dispatch(new SetFollowingPausedAction(false));
            if (this.showDistance()) {
                this.store.dispatch(new ToggleDistanceAction());
            }
            this.locationService.moveMapToGpsPosition(CENTER_ANIMATION_DURATION_MILLISECONDS);
            return;
        }
        // following
        if (this.isRecording()) {
            this.store.dispatch(new SetFollowingAction(false));
            return;
        }
        if (!this.isRecording()) {
            this.locationService.disable();
            return;
        }
    }

    public canRecord() {
        return this.recordedRouteService.canRecord();
    }

    public isRecording() {
        return this.recordedRouteService.isRecording();
    }

    public async toggleRecording() {
        if (this.isRecording()) {
            this.toastService.confirm({
                message: this.resources.areYouSureYouWantToStopRecording,
                type: "YesNo",
                confirmAction: () => {
                    this.store.dispatch(new SetFollowingAction(true));
                    this.recordedRouteService.stopRecording();
                }
            });
        } else {
            if (this.runningContextService.isCapacitor && this.runningContextService.isIos) {
                this.recordedRouteService.startRecording();
                return;
            }
            const { enabled } = await BatteryOptimization.isBatteryOptimizationEnabled();
            if (!enabled) {
                this.recordedRouteService.startRecording();
                return;
            }
            if (this.store.selectSnapshot((s: ApplicationState) => s.configuration).isShowBatteryConfirmation) {
                this.toastService.confirm({
                    message: this.resources.turnOffBatteryOptimization,
                    type: "Custom",
                    confirmAction: () => {
                        BatteryOptimization.openBatteryOptimizationSettings();
                    },
                    declineAction: () => {
                        this.store.dispatch(new StopShowingBatteryConfirmationAction());
                    },
                    customConfirmText: this.resources.ok,
                    customDeclineText: this.resources.dontShowThisMessageAgain
                });
            }
            this.recordedRouteService.startRecording();
        }
    }

    public toggleAddRecordingPoi() {
        const selectedRoute = this.selectedRouteService.getSelectedRoute();
        if (selectedRoute && (selectedRoute.state === "Poi" || selectedRoute.state === "Route")) {
            this.store.dispatch(new ChangeRouteStateAction(selectedRoute.id, "ReadOnly"));
        }
        this.store.dispatch(new ToggleAddRecordingPoiAction());
    }

    private clearLocationFeatureCollection() {
        this.locationFeatures.set({
            type: "FeatureCollection",
            features: []
        });
        this.clearDistanceFeatureCollection();
    }

    private updateLocationFeatureCollection(center: LatLngAltTime, radius: number, heading: number) {
        const features: GeoJSON.Feature<GeoJSON.Geometry>[] = [{
            type: "Feature",
            properties: { heading },
            geometry: {
                type: "Point",
                coordinates: SpatialHelper.toCoordinate(center)
            }
        }];
        if (radius != null) {
            features.push(SpatialHelper.getCirclePolygonFeature(center, radius));
        }
        this.locationFeatures.set({
            type: "FeatureCollection",
            features
        });
        this.updateDistanceFeatureCollection();
    }

    private clearDistanceFeatureCollection() {
        this.distanceFeatures.set({
            type: "FeatureCollection",
            features: []
        });
    }

    private updateDistanceFeatureCollection() {
        const gps = this.locationService.getLocationCenter();
        if (!this.isActive() || !this.showDistance() || gps == null) {
            this.clearDistanceFeatureCollection();
            return;
        }

        const center = this.mapComponent.mapInstance.getCenter();
        const distance = SpatialHelper.getDistanceInMeters(center, gps);
        const units = this.store.selectSnapshot((s: ApplicationState) => s.configuration).units;
        const factor = units === "metric" ? 1000.0 : 1609.344;
        this.distanceFeatures.set({
            type: "FeatureCollection",
            features: [{
                type: "Feature",
                properties: {},
                geometry: {
                    type: "LineString",
                    coordinates: [SpatialHelper.toCoordinate(gps), SpatialHelper.toCoordinate(center)]
                }
            },
            {
                type: "Feature",
                properties: {
                    distance: (distance / factor).toFixed(2) + " " + this.resources.getLongDistanceUnitString(units)
                },
                geometry: {
                    type: "Point",
                    coordinates: SpatialHelper.toCoordinate(center)
                }
            }]
        });
    }
}
