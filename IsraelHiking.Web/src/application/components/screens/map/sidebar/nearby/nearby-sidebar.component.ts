import { Component, ViewEncapsulation, computed, inject, signal } from "@angular/core";
import { Router } from "@angular/router";
import { Dir } from "@angular/cdk/bidi";
import { MatIconButton } from "@angular/material/button";
import { MatRipple } from "@angular/material/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Store } from "@ngxs/store";
import { combineLatest } from "rxjs";
import type { Immutable } from "immer";

import { BottomSheetHeaderComponent } from "../../../../shared/bottom-sheet-header.component";
import { PoiTileComponent } from "../../../../shared/poi-tile.component";
import { PoiCategoryChipsComponent } from "../layers/poi-category-chips.component";
import { AnalyticsDirective } from "../../../../../directives/analytics.directive";
import { ResourcesService } from "../../../../../services/resources.service";
import { SidebarService } from "../../../../../services/sidebar.service";
import { SearchResultsProvider } from "../../../../../services/search-results.provider";
import { SpatialHelper } from "../../../../../services/spatial.helper";
import { RouteStrings } from "../../../../../services/hash.service";
import type { ApplicationState, SearchResultsPointOfInterest } from "../../../../../models";

/**
 * The named places with a photo closest to the map center, in the categories the map shows, so what is around can be seen at
 * a glance instead of by opening the points one by one. The list follows the map as it moves.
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

    /** The places around the map center, or null until the first of them are read */
    public readonly results = signal<SearchResultsPointOfInterest[]>(null);

    /** The places whose image arrived, so a slow network never shows an empty frame and a place whose image fails is left out */
    public readonly shownResults = computed(() => (this.results() ?? []).filter(result => this.loadedImages().has(this.getImageUrl(result))));

    private readonly loadedImages = signal(new Set<string>());

    /** Counts the loads, so that the places of an earlier map center which arrive late are ignored */
    private loadCount = 0;

    constructor() {
        combineLatest([
            this.store.select((state: ApplicationState) => state.locationState),
            this.store.select((state: ApplicationState) => state.layersState.visiblePoisCategories)
        ]).pipe(takeUntilDestroyed()).subscribe(([, categories]) => this.load(categories));
    }

    public close() {
        this.sidebarService.hide();
    }

    public open(result: SearchResultsPointOfInterest) {
        this.router.navigate([RouteStrings.POI, result.source, result.id],
            { queryParams: { language: this.resources.getCurrentLanguageCodeSimplified() } });
    }

    public getImageUrl(result: SearchResultsPointOfInterest): string {
        return this.resources.getResizedImageUrl(result.image, NearbySidebarComponent.IMAGE_SIZE);
    }

    public getDistanceFromMapCenter(result: SearchResultsPointOfInterest): number {
        const location = this.store.selectSnapshot((s: ApplicationState) => s.locationState);
        return SpatialHelper.getDistanceInMeters({ lat: location.latitude, lng: location.longitude }, result.location);
    }

    private async load(categories: Immutable<string[]>) {
        const load = ++this.loadCount;
        const results = await this.searchResultsProvider.getNearbyPlaces(categories);
        if (this.loadCount !== load) {
            return;
        }
        this.results.set(results);
        for (const result of results) {
            this.loadImage(this.getImageUrl(result));
        }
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
