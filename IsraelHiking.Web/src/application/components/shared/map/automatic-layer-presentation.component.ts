import { Component, OnInit, OnChanges, SimpleChanges, OnDestroy, OutputRefSubscription, inject, input } from "@angular/core";
import { MapComponent, MapService } from "@maplibre/ngx-maplibre-gl";
import { Subject, firstValueFrom, mergeMap, skip } from "rxjs";
import { Store } from "@ngxs/store";
import type { SourceSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";

import { DefaultStyleService } from "../../../services/default-style.service";
import { ResourcesService } from "../../../services/resources.service";
import type { ApplicationState, EditableLayer, LanguageCode, LayerData } from "../../../models";

/**
 * The layer types maplibre renders into a terrain tile's drape texture. Any other type ends the run of draped
 * layers, and the next draped layer after it starts a new one, costing another texture per terrain tile.
 */
const DRAPED_LAYER_TYPES = new Set(["background", "fill", "line", "raster", "hillshade", "color-relief"]);

@Component({
    selector: "auto-layer",
    templateUrl: "./automatic-layer-presentation.component.html"
})
export class AutomaticLayerPresentationComponent implements OnInit, OnChanges, OnDestroy {
    public readonly visible = input<boolean>();
    public readonly before = input<string>();
    public readonly isBaselayer = input<boolean>();
    public readonly layerData = input<EditableLayer>();
    public readonly allowOffline = input<boolean>();
    /** Paints a built-in base map in a few greys, so what is drawn on top of it stands out */
    public readonly muted = input(false);

    private readonly subscriptions: OutputRefSubscription[] = [];
    private jsonSourcesIds: string[] = [];
    private jsonLayersIds: string[] = [];
    private readonly mapLoadedPromise: Promise<void>;
    private currentLanguageCode: LanguageCode;
    private readonly recreateQueue = new Subject<() => Promise<void>>();
    private isDestroyed = false;


    private readonly mapComponent = inject(MapComponent);
    private readonly mapService = inject(MapService);
    private readonly defaultStyleService = inject(DefaultStyleService);
    private readonly resources = inject(ResourcesService);
    private readonly store = inject(Store);

    constructor() {
        this.subscriptions.push(this.recreateQueue.pipe(mergeMap((action: () => Promise<void>) => action(), 1)).subscribe());
        this.mapLoadedPromise = firstValueFrom(this.mapService.mapLoaded$);
    }

    public ngOnInit() {
        this.addLayerRecreationQuqueItem(null, this.layerData());
        this.currentLanguageCode = this.store.selectSnapshot((s: ApplicationState) => s.configuration).language.code;
        this.subscriptions.push(this.store.select((state: ApplicationState) => state.configuration.language).subscribe((language) => {
            if (this.currentLanguageCode !== language.code) {
                this.addLayerRecreationQuqueItem(this.layerData(), this.layerData());
            }
            this.currentLanguageCode = language.code;
        }));
        this.subscriptions.push(this.store.select((state: ApplicationState) => state.inMemoryState.downloadedAreas).pipe(skip(1)).subscribe(() => {
            this.addLayerRecreationQuqueItem(this.layerData(), this.layerData());
        }));
        this.subscriptions.push(this.store.select((state: ApplicationState) => state.configuration.units).pipe(skip(1)).subscribe(() => {
            this.addLayerRecreationQuqueItem(this.layerData(), this.layerData());
        }));
        this.subscriptions.push(this.store.select((state: ApplicationState) => state.inMemoryState.effectiveTheme).pipe(skip(1)).subscribe(() => {
            this.addLayerRecreationQuqueItem(this.layerData(), this.layerData());
        }));
    }

    public ngOnDestroy() {
        this.isDestroyed = true;
        this.addLayerRecreationQuqueItem(this.layerData(), null);
        this.recreateQueue.complete();
        for (const subscription of this.subscriptions) {
            subscription.unsubscribe();
        }
    }

    public ngOnChanges(changes: SimpleChanges) {
        if (changes.layerData?.firstChange) {
            return;
        }

        this.addLayerRecreationQuqueItem(changes.layerData ? changes.layerData.previousValue : this.layerData(), this.layerData());
    }

    private updateSourcesAndLayers(layerData: LayerData, sources: Record<string, SourceSpecification>, layers: LayerSpecification[]) {
        if (!this.visible() || this.isDestroyed) {
            return;
        }
        for (let sourceKey of Object.keys(sources)) {
            const source = sources[sourceKey];
            if (!this.isBaselayer()) {
                sourceKey = layerData.key + "_" + sourceKey;
            }
            this.mapComponent.mapInstance.addSource(sourceKey, source);
            this.jsonSourcesIds.push(sourceKey);
        }
        // The style goes in as two chunks that keep its order: everything up to its first non-draped layer joins
        // the draped region, the rest goes after it. A style that is all lines and fills has no second chunk,
        // one that starts with a symbol has no first.
        const beforeDraped = this.getBeforeDraped();
        let reachedNonDraped = false;
        for (const layer of layers) {
            if (!this.isBaselayer() && layer.metadata && !(layer.metadata as Record<string, unknown>)["IHM:overlay"]) {
                continue;
            }
            if (!this.isBaselayer() && layer.type === "background") {
                continue;
            }
            if (!this.isBaselayer() && layer.type !== "background") {
                layer.id = layerData.key + "_" + layer.id;
                layer.source = layerData.key + "_" + layer.source;
            }
            if (reachedNonDraped || !DRAPED_LAYER_TYPES.has(layer.type)) {
                reachedNonDraped = true;
                this.mapComponent.mapInstance.addLayer(layer, this.before());
            } else {
                this.mapComponent.mapInstance.addLayer(layer, beforeDraped);
            }
            this.jsonLayersIds.push(layer.id);
        }
    }

    /**
     * The placeholder that ends the draped region of the main map's style. A map without it, like the layer preview,
     * gets the draped layers at the regular position, since maplibre drops a layer added before a missing one.
     */
    private getBeforeDraped(): string {
        const beforeDraped = this.isBaselayer() ? this.resources.endOfBaseDrapedLayers : this.resources.endOfOverlaysDrapedLayers;
        return this.mapComponent.mapInstance.getLayer(beforeDraped) ? beforeDraped : this.before();
    }

    private createLayer(layerData: EditableLayer, styleLike: StyleSpecification) {
        this.updateSourcesAndLayers(layerData, styleLike.sources, styleLike.layers);

        if (this.isBaselayer()) {
            this.mapComponent.mapInstance.setMinZoom(Math.max(layerData.minZoom - 1, 0));
        }
    }

    private removeLayer() {
        for (const layerId of this.jsonLayersIds) {
            this.mapComponent.mapInstance.removeLayer(layerId);
        }
        this.jsonLayersIds = [];
        for (const sourceId of this.jsonSourcesIds) {
            this.mapComponent.mapInstance.removeSource(sourceId);
        }
        this.jsonSourcesIds = [];
    }

    /**
     * This adds a recreate method to a queue that will run every time the previous recreate finishes.
     * This allows avoiding a race condition between the init and changes of this component.
     * The new style is fetched before the old layer is removed, so the map keeps drawing while a slow network is waited on.
     * @param oldLayer - the old layer data to remove
     * @param newLayer - the new layer data to add
     */
    private addLayerRecreationQuqueItem(oldLayer: LayerData, newLayer: EditableLayer) {
        this.recreateQueue.next(async () => {
            if (!this.mapComponent.mapInstance?.loaded()) {
                await this.mapLoadedPromise;
            }
            const styleLike = newLayer == null
                ? null
                : await this.defaultStyleService.getSourcesAndLayers(newLayer, this.visible(), this.allowOffline() ? "allow-offline" : "online-only", this.muted());
            if (oldLayer != null) {
                this.removeLayer();
            }
            if (newLayer != null) {
                this.createLayer(newLayer, styleLike);
            }
        });
    }
}