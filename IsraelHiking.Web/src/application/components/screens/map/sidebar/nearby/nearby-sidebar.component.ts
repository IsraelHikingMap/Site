import { Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, computed, inject, signal } from "@angular/core";
import { Router } from "@angular/router";
import { Dir } from "@angular/cdk/bidi";
import { MatIconButton } from "@angular/material/button";
import { MatRipple } from "@angular/material/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Store } from "@ngxs/store";
import { combineLatest } from "rxjs";

import { BottomSheetHeaderComponent } from "../../../../shared/bottom-sheet-header.component";
import { PoiTileComponent } from "../../../../shared/poi-tile.component";
import { PoiCategoryChipsComponent } from "../layers/poi-category-chips.component";
import { AnalyticsDirective } from "../../../../../directives/analytics.directive";
import { ResourcesService } from "../../../../../services/resources.service";
import { SidebarService } from "../../../../../services/sidebar.service";
import { SearchResultsProvider, type NoNearbyPlacesReason } from "../../../../../services/search-results.provider";
import { SpatialHelper } from "../../../../../services/spatial.helper";
import { MapService } from "../../../../../services/map.service";
import { RouteStrings } from "../../../../../services/hash.service";
import { SetHighlightedPoiAction } from "../../../../../reducers/in-memory.reducer";
import type { ApplicationState, LatLngAltTime, SearchResultsPointOfInterest } from "../../../../../models";

/**
 * The named places with a photo the map shows around its center, where they are not hidden by the panel, so what is
 * around can be seen at a glance instead of by opening the points one by one. The list follows the map as it moves, and
 * a place picked in it is marked on the map rather than opened, so the map and the list stay where they are.
 */
@Component({
    selector: "nearby-sidebar",
    templateUrl: "./nearby-sidebar.component.html",
    styleUrls: ["./nearby-sidebar.component.scss"],
    encapsulation: ViewEncapsulation.None,
    imports: [Dir, MatIconButton, MatRipple, AnalyticsDirective, BottomSheetHeaderComponent, PoiTileComponent, PoiCategoryChipsComponent]
})
export class NearbySidebarComponent {

    /** The size the search's nearby tiles load as well, one of the sizes Wikimedia keeps ready */
    private static readonly IMAGE_SIZE = 250;

    public readonly resources = inject(ResourcesService);

    private readonly sidebarService = inject(SidebarService);
    private readonly searchResultsProvider = inject(SearchResultsProvider);
    private readonly router = inject(Router);
    private readonly store = inject(Store);
    private readonly mapService = inject(MapService);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly highlightedPoi = this.store.selectSignal((state: ApplicationState) => state.inMemoryState.highlightedPoi);

    /** The places around the map center, or null until the first of them are read */
    public readonly results = signal<SearchResultsPointOfInterest[]>(null);

    /** What to do to see places when there are none, or null when there are */
    public readonly emptyMessage = signal<string>(null);

    /** The places whose image arrived, so a slow network never shows an empty frame and a place whose image fails is left out */
    public readonly shownResults = computed(() => (this.results() ?? []).filter(result => this.loadedImages().has(this.getImageUrl(result))));

    private readonly loadedImages = signal(new Set<string>());

    /** Counts the loads, so that the places of an earlier map center which arrive late are ignored */
    private loadCount = 0;

    constructor() {
        afterNextRender(() => combineLatest([
            this.store.select((state: ApplicationState) => state.locationState),
            this.store.select((state: ApplicationState) => state.layersState.visiblePoisCategories)
        ]).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load()));
        this.destroyRef.onDestroy(() => this.store.dispatch(new SetHighlightedPoiAction(null)));
    }

    public close() {
        this.sidebarService.hide();
    }

    /** Marks the place on the map, or clears the mark when it is already there, so the list never opens a place by surprise */
    public toggleHighlight(result: SearchResultsPointOfInterest) {
        this.store.dispatch(new SetHighlightedPoiAction(this.isHighlighted(result) ? null : result));
    }

    public open(result: SearchResultsPointOfInterest) {
        this.router.navigate([RouteStrings.POI, result.source, result.id],
            { queryParams: { language: this.resources.getCurrentLanguageCodeSimplified() } });
    }

    public isHighlighted(result: SearchResultsPointOfInterest): boolean {
        const highlighted = this.highlightedPoi();
        return highlighted?.source === result.source && highlighted?.id === result.id;
    }

    public getImageUrl(result: SearchResultsPointOfInterest): string {
        return this.resources.getResizedImageUrl(result.image, NearbySidebarComponent.IMAGE_SIZE);
    }

    public getDistanceFromMapCenter(result: SearchResultsPointOfInterest): number {
        const location = this.store.selectSnapshot((s: ApplicationState) => s.locationState);
        return SpatialHelper.getDistanceInMeters({ lat: location.latitude, lng: location.longitude }, result.location);
    }

    private async load() {
        const load = ++this.loadCount;
        const panel = this.element.nativeElement.closest<HTMLElement>("bottom-sheet, mat-sidenav");
        await this.mapService.waitForIdle();
        await Promise.allSettled(panel.getAnimations().map(animation => animation.finished));
        if (this.loadCount !== load) {
            return;
        }
        const panelArea = panel.getBoundingClientRect();
        const isInView = (latlng: LatLngAltTime) => this.isInView(latlng, panelArea);
        const results = this.searchResultsProvider.getNearbyPlaces(isInView);
        this.emptyMessage.set(results.length === 0 ? this.getEmptyMessage(this.searchResultsProvider.getNoNearbyPlacesReason(isInView)) : null);
        this.results.set(results);
        for (const result of results) {
            this.loadImage(this.getImageUrl(result));
        }
    }

    private getEmptyMessage(reason: NoNearbyPlacesReason): string {
        switch (reason) {
            case "zoom-in":
                return this.resources.zoomInToSeePlaces;
            case "no-categories":
                return this.resources.selectACategory;
            case "other-categories":
                return this.resources.selectMoreCategoriesOrMoveTheMap;
            default:
                return this.resources.noPlacesWithPhotosAround;
        }
    }

    /** Whether a place is on the screen and not behind the panel, which is measured where it rests once it slid in */
    private isInView(latlng: LatLngAltTime, panelArea: DOMRect): boolean {
        const point = this.mapService.project(latlng);
        const isOnScreen = point.x >= 0 && point.y >= 0 && point.x <= window.innerWidth && point.y <= window.innerHeight;
        const isBehindPanel = point.x >= panelArea.left && point.x <= panelArea.right && point.y >= panelArea.top && point.y <= panelArea.bottom;
        return isOnScreen && !isBehindPanel;
    }

    private loadImage(url: string) {
        if (this.loadedImages().has(url)) {
            return;
        }
        const image = new Image();
        image.fetchPriority = "low";
        image.onload = () => this.loadedImages.update(urls => new Set(urls).add(url));
        image.src = url;
    }
}
