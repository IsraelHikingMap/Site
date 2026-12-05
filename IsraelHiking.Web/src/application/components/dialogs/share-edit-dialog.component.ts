import { Component, inject, signal } from "@angular/core";
import { Dir } from "@angular/cdk/bidi";
import { MatDialogTitle, MatDialogClose, MatDialogContent, MAT_DIALOG_DATA, MatDialogActions, MatDialog, MatDialogRef } from "@angular/material/dialog";
import { MatAnchor, MatButtonModule } from "@angular/material/button";
import { CdkScrollable } from "@angular/cdk/scrolling";
import { MatFormField, MatLabel, MatHint } from "@angular/material/form-field";
import { MatInput } from "@angular/material/input";
import { FormsModule } from "@angular/forms";
import { MatCheckbox, MatCheckboxChange } from "@angular/material/checkbox";
import { MatTooltip } from "@angular/material/tooltip";
import { MatRadioButton, MatRadioGroup } from "@angular/material/radio";
import { CdkTextareaAutosize } from "@angular/cdk/text-field";
import { MapComponent, ControlComponent } from "@maplibre/ngx-maplibre-gl";
import { Store } from "@ngxs/store";
import { Immutable } from "immer";
import type { Map, StyleSpecification } from "maplibre-gl";

import { LayersComponent } from "../shared/map/layers.component";
import { ShareShowDialogComponent } from "./share-show-dialog.component";
import { RoutesPathComponent } from "../shared/map/routes-path.component";
import { DistancePipe } from "../../pipes/distance.pipe";
import { AnalyticsDirective } from "../../directives/analytics.directive";
import { ResourcesService } from "../../services/resources.service";
import { ToastService } from "../../services/toast.service";
import { SelectedRouteService } from "../../services/selected-route.service";
import { ShareUrlsService } from "../../services/share-urls.service";
import { RunningContextService } from "../../services/running-context.service";
import { DefaultStyleService } from "../../services/default-style.service";
import { RouteStatisticsService } from "../../services/route-statistics.service";
import { ImageResizeService } from "../../services/image-resize.service";
import { MapService } from "../../services/map.service";
import { SetActivityTypeAction } from "../../reducers/user.reducer";
import type { ActivityType, ApplicationState, DataContainer, ShareUrl } from "../../models";

export type ShareEditDialogComponentData = {
    fullShareUrl: ShareUrl,
    /**
     * The possible data continer to update the share with,
     * `null` in case of editing an existing share
     */
    dataContainer: DataContainer,
    hasHiddenRoutes: boolean
};

@Component({
    selector: "share-edit-dialog",
    templateUrl: "./share-edit-dialog.component.html",
    imports: [Dir, MatDialogTitle, MatDialogClose, CdkScrollable, MatDialogContent, MatFormField, MatLabel, MatInput, FormsModule, MatCheckbox, MatHint, AnalyticsDirective, MatAnchor, MapComponent, LayersComponent, MatRadioGroup, MatRadioButton, MatDialogActions, MatFormField, ControlComponent, MatButtonModule, MatTooltip, RoutesPathComponent, DistancePipe, CdkTextareaAutosize]
})
export class ShareEditDialogComponent {
    public readonly shareUrl: ShareUrl;

    public readonly isLoading = signal(false);
    public readonly canUpdate: boolean;
    public readonly updateCurrentShare = signal(false);
    public readonly hasHiddenRoutes: boolean;
    public readonly style: StyleSpecification;
    public readonly base64Preview = signal<string>(null);
    public readonly routesGeoJson: GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.Point>;
    public readonly canPublishPublic = signal(false);

    public readonly resources = inject(ResourcesService);

    private map: Map;

    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly shareUrlsService = inject(ShareUrlsService);
    private readonly toastService = inject(ToastService);
    private readonly runningContextService = inject(RunningContextService);
    private readonly defaultStyleService = inject(DefaultStyleService);
    private readonly store = inject(Store);
    private readonly matDialog = inject(MatDialog);
    private readonly matDialogRef = inject(MatDialogRef);
    private readonly routeStatisticsService = inject(RouteStatisticsService);
    private readonly imageResizeService = inject(ImageResizeService);
    private readonly mapService = inject(MapService);
    private readonly data = inject<ShareEditDialogComponentData>(MAT_DIALOG_DATA);

    constructor() {
        const locationState = this.store.selectSnapshot((state: ApplicationState) => state.locationState);
        this.style = this.defaultStyleService.getStyleWithPlaceholders();
        this.style.zoom = locationState.zoom;
        this.style.center = [locationState.longitude, locationState.latitude];
        const userInfo = this.store.selectSnapshot((state: ApplicationState) => state.userState.userInfo);
        const activityType = this.store.selectSnapshot((state: ApplicationState) => state.userState.prefferedActivityType) ?? "Unknown";
        this.hasHiddenRoutes = this.data.hasHiddenRoutes;
        this.shareUrl = this.data.fullShareUrl;
        if (this.shareUrl != null && userInfo && this.shareUrl.osmUserId.toString() === userInfo.id.toString()) {
            this.shareUrl.public = this.shareUrl.public ?? false;
            this.shareUrl.type = this.shareUrl.type || activityType;
            this.shareUrl.difficulty = this.shareUrl.difficulty || "Unknown";
            this.shareUrl.base64Preview = this.shareUrlsService.getImageUrlFromShareId(this.shareUrl.id);
            this.base64Preview.set(this.shareUrl.base64Preview);
            this.canUpdate = true;
            this.shareUrl.dataContainer = this.data.dataContainer ?? this.shareUrl.dataContainer;
            this.updateCurrentShare.set(true);
        } else {
            this.shareUrl = {
                id: "",
                osmUserId: userInfo?.id ?? "",
                title: this.data.dataContainer.routes[0]?.name ?? "",
                description: this.data.dataContainer.routes[0]?.description ?? "",
                type: activityType,
                difficulty: "Unknown",
                public: false,
                base64Preview: null,
                dataContainer: this.data.dataContainer
            };
        }
        const geojson: GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.Point> = { type: "FeatureCollection", features: [] };
        for (const route of this.shareUrl.dataContainer.routes) {
            geojson.features = geojson.features.concat(this.selectedRouteService.createFeaturesForRoute(route));
        }
        this.routesGeoJson = geojson;
        this.updateStatistics();
        this.shareUrlsService.getUserPermissions().then((permissions) => {
            this.canPublishPublic.set(permissions.canPublishPublic);
        });
    }

    private setPreview(value: string) {
        this.base64Preview.set(value);
        this.shareUrl.base64Preview = value;
    }

    public async mapLoaded(map: Map) {
        this.map = map;
        this.mapService.setTransformRequest(map);
        this.mapService.addArrowToMap(map);
        if (this.shareUrl.dataContainer) {
            this.map.fitBounds([this.shareUrl.dataContainer.southWest, this.shareUrl.dataContainer.northEast], { duration: 0 });
        }
    }

    public isApp(): boolean {
        return this.runningContextService.isCapacitor;
    }

    /**
     * Allow uploading only when the map is loaded or there's an image already
     * @returns true if the map is loaded
     */
    public canUpload(): boolean {
        return this.map != null || this.base64Preview() != null;
    }

    public async uploadShareUrl() {
        this.isLoading.set(true);
        if (this.base64Preview() == null) {
            this.setPreview(this.map.getCanvas().toDataURL("image/png"));
        }
        this.shareUrl.title = this.shareUrl.title.trim();
        this.shareUrl.description = this.shareUrl.description.trim();
        try {
            const shareUrl = this.updateCurrentShare()
                ? await this.shareUrlsService.updateShareUrl(this.shareUrl)
                : await this.shareUrlsService.createShareUrl(this.shareUrl);

            this.shareUrlsService.setShareUrl(shareUrl);
            this.toastService.success(this.resources.dataUpdatedSuccessfully);
            this.matDialogRef.close();
            this.matDialog.open<ShareShowDialogComponent, Immutable<ShareUrl>>(ShareShowDialogComponent, {
                data: shareUrl,
                width: "480px"
            });
        } catch (ex) {
            this.toastService.error(ex, this.resources.unableToGenerateUrl);
        } finally {
            this.isLoading.set(false);
        }
    }

    private updateStatistics() {
        let latlngs = this.selectedRouteService.getLatlngs(this.shareUrl.dataContainer.routes[0]);
        if (latlngs == null || latlngs.length == 0) {
            this.shareUrl.gain = 0;
            this.shareUrl.loss = 0;
            this.shareUrl.length = 0;
            this.shareUrl.start = this.data.dataContainer.routes[0].markers[0].latlng;
            return;
        }
        this.shareUrl.start = latlngs[0];
        const statistics = this.routeStatisticsService.getStatisticsForStandAloneRoute(latlngs);
        for (let routeIndex = 1; routeIndex < this.shareUrl.dataContainer.routes.length; routeIndex++) {
            latlngs = this.selectedRouteService.getLatlngs(this.shareUrl.dataContainer.routes[routeIndex]);
            const otherStatistics = this.routeStatisticsService.getStatisticsForStandAloneRoute(latlngs);
            statistics.gain += otherStatistics.gain;
            statistics.loss += otherStatistics.loss;
            statistics.length += otherStatistics.length;
        }
        this.shareUrl.gain = statistics.gain;
        this.shareUrl.loss = statistics.loss;
        this.shareUrl.length = statistics.length;
    }

    public async addImage(event: Event) {
        const target = event.target as HTMLInputElement;
        const file = target.files?.[0];
        if (file == null) {
            return;
        }
        this.setPreview(await this.imageResizeService.resizeImage(file, 1920));
    }

    public removeImage() {
        this.setPreview(null);
    }

    public updateCurrentShareChanged(event: MatCheckboxChange) {
        if (event.checked) {
            this.setPreview(this.shareUrlsService.getImageUrlFromShareId(this.shareUrl.id));
        } else {
            this.removeImage();
        }
    }

    public setActivityType(activityType: ActivityType) {
        this.shareUrl.type = activityType;
        this.store.dispatch(new SetActivityTypeAction(activityType));
    }

    // Alow pasting image from clipboard
    public async pasteImage() {
        try {
            const items = await navigator.clipboard.read();
            for (const item of items) {
                // Find image types (e.g., 'image/png')
                const imageType = item.types.find(type => type.startsWith("image/"));
                if (!imageType) {
                    continue;
                }
                const blob = await item.getType(imageType);
                this.setPreview(await this.imageResizeService.resizeImage(blob as File, 1920));
            }
        } catch {
            // ignore
        }


    }
}
