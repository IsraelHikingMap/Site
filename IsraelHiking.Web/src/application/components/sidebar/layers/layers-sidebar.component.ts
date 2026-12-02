import { Component, inject, computed, signal, ViewEncapsulation } from "@angular/core";
import { MatDialog } from "@angular/material/dialog";
import { Dir } from "@angular/cdk/bidi";
import { MatButton, MatIconButton } from "@angular/material/button";
import { MatDivider } from "@angular/material/divider";
import { MatSlider, MatSliderThumb } from "@angular/material/slider";
import { MatTooltip } from "@angular/material/tooltip";
import { Store } from "@ngxs/store";
import type { Immutable } from "immer";

import { PointsOfInterestCategoriesComponent } from "./points-of-interest-categories.component";
import { LayerTileComponent } from "./layer-tile.component";
import { ManageLayersDialogComponent } from "./manage-layers-dialog.component";
import { MatBadge } from "@angular/material/badge";
import { LegendDialogComponent } from "../../dialogs/legend-dialog.component";
import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { ResourcesService } from "../../../services/resources.service";
import { LayersService } from "../../../services/layers.service";
import { StyleThumbnailService } from "../../../services/style-thumbnail.service";
import { SidebarService } from "../../../services/sidebar.service";
import { PurchaseService } from "../../../services/purchase.service";
import { RunningContextService } from "../../../services/running-context.service";
import { ToastService } from "../../../services/toast.service";

import { BottomSheetHeaderComponent } from "../../bottom-sheet-header.component";
import { DEFAULT_OVERLAYS, HIKING_MAP, MTB_MAP } from "../../../reducers/initial-state";
import type { ApplicationState, EditableLayer } from "../../../models";

@Component({
    selector: "layers-sidebar",
    templateUrl: "./layers-sidebar.component.html",
    styleUrls: ["./layers-sidebar.component.scss"],
    encapsulation: ViewEncapsulation.None,
    imports: [Dir, MatButton, MatIconButton, MatDivider, MatBadge, LayerTileComponent, AnalyticsDirective, MatSlider, MatSliderThumb, MatTooltip, PointsOfInterestCategoriesComponent, BottomSheetHeaderComponent]
})
export class LayersSidebarComponent {

    public readonly resources = inject(ResourcesService);

    private readonly dialog = inject(MatDialog);
    private readonly layersService = inject(LayersService);
    private readonly styleThumbnailService = inject(StyleThumbnailService);

    private readonly sidebarService = inject(SidebarService);
    private readonly purchaseService = inject(PurchaseService);
    private readonly runningContextService = inject(RunningContextService);
    private readonly toastService = inject(ToastService);

    private readonly store = inject(Store);

    private readonly userBaseLayers = this.store.selectSignal((state: ApplicationState) => state.layersState.baseLayers);
    private readonly userOverlays = this.store.selectSignal((state: ApplicationState) => state.layersState.overlays);
    public readonly defaultBaseLayers = this.layersService.defaultBaseLayers;
    public readonly lockedBaseLayers = this.layersService.lockedBaseLayers;
    public readonly baseLayers = computed(() => this.userBaseLayers().filter(l => this.layersService.isShownInPanel(l, false)));
    public readonly defaultOverlays = DEFAULT_OVERLAYS;
    public readonly overlays = computed(() => this.userOverlays().filter(l => this.layersService.isShownInPanel(l, true)));
    /** How many base maps the panel does not list, so the user can tell some are hidden and not gone. */
    public readonly hiddenBaseLayersCount = computed(() =>
        this.userBaseLayers().length - this.baseLayers().length);
    /** How many overlays the panel does not list, so the user can tell some are hidden and not gone. */
    public readonly hiddenOverlaysCount = computed(() =>
        this.userOverlays().length - this.overlays().length);
    /** The user's overlays that are on, each shown with its opacity so it can be faded without opening its properties. */
    public readonly visibleUserOverlays = computed(() => this.overlays().filter(o => this.layersService.isOverlayVisible(o as EditableLayer)));
    /** The opacity shown while a slider is dragged, before it is stored when the slider is let go. */
    private readonly draggedOpacity = signal<Record<string, number>>({});

    public close() {
        this.sidebarService.hide();
    }

    public isBaseLayerSelected(baseLayer: EditableLayer): boolean {
        return this.layersService.isBaseLayerSelected(baseLayer);
    }

    public selectBaseLayer(baseLayer: EditableLayer) {
        this.layersService.selectBaseLayer(baseLayer.key);
    }

    /** The subscription can only be bought in the app, so the browser tells the user where to get it instead. */
    public orderSubscription() {
        if (!this.runningContextService.isCapacitor) {
            this.toastService.info(this.resources.mapeakProIsPurchasedInTheApp);
            return;
        }
        if (this.store.selectSnapshot((s: ApplicationState) => s.userState.userInfo) == null) {
            this.toastService.warning(this.resources.loginRequired);
            return;
        }
        this.purchaseService.showPaywall();
    }

    public toggleVisibility(overlay: EditableLayer) {
        this.layersService.toggleOverlay(overlay);
    }

    public isOverlayVisible(overlay: EditableLayer): boolean {
        return this.layersService.isOverlayVisible(overlay);
    }

    public isAllOverlaysHidden(): boolean {
        return this.layersService.isAllOverlaysHidden();
    }

    public hideAllOverlays(event: Event) {
        event.stopPropagation();
        if (this.isAllOverlaysHidden()) {
            return;
        }
        this.layersService.hideAllOverlays();
    }

    public getThumbnail(layer: Immutable<EditableLayer>): string {
        return this.layersService.getThumbnail(layer) ?? this.styleThumbnailService.get(layer);
    }

    public openManage(isOverlay: boolean) {
        ManageLayersDialogComponent.open(this.dialog, { isOverlay });
    }

    public openAdd(isOverlay: boolean) {
        ManageLayersDialogComponent.open(this.dialog, { isOverlay, isAdding: true });
    }

    public dragOpacity(overlay: Immutable<EditableLayer>, opacity: number) {
        this.draggedOpacity.update(dragged => ({ ...dragged, [overlay.key]: opacity }));
    }

    public setOpacity(overlay: Immutable<EditableLayer>, opacity: number) {
        this.draggedOpacity.update(dragged => ({ ...dragged, [overlay.key]: undefined }));
        this.layersService.updateOverlay(overlay, { ...overlay, opacity } as EditableLayer);
    }

    public opacityPercent(overlay: Immutable<EditableLayer>): string {
        return `${Math.round((this.draggedOpacity()[overlay.key] ?? overlay.opacity ?? 1) * 100)}%`;
    }

    public editLayer(event: Event, layer: Immutable<EditableLayer>, isOverlay: boolean) {
        event.stopPropagation();
        ManageLayersDialogComponent.open(this.dialog, { key: layer.key, isOverlay });
    }

    public hasLegend(layer: Immutable<EditableLayer>): boolean {
        return layer.key === HIKING_MAP || layer.key === MTB_MAP;
    }

    public openLegend(layer: Immutable<EditableLayer>) {
        this.dialog.open<LegendDialogComponent, string>(LegendDialogComponent, { width: "480px", data: layer.key });
    }
}
