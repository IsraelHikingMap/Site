import { Component, computed, inject, input, output } from "@angular/core";
import { Router } from "@angular/router";
import { Dir } from "@angular/cdk/bidi";
import { NgClass } from "@angular/common";
import { MatButton } from "@angular/material/button";

import { AnalyticsDirective } from "../../../../directives/analytics.directive";
import { PoiRowComponent } from "../../../shared/poi-row.component";
import { ResourcesService } from "../../../../services/resources.service";
import { RouteStrings } from "../../../../services/hash.service";
import { SearchResultsProvider } from "../../../../services/search-results.provider";
import type { SearchResultsPointOfInterest } from "../../../../models";

@Component({
    selector: "cluster-overlay",
    templateUrl: "./cluster-overlay.component.html",
    styleUrls: ["./cluster-overlay.component.scss"],
    imports: [Dir, MatButton, AnalyticsDirective, NgClass, PoiRowComponent]
})
export class ClusterOverlayComponent {

    public readonly features = input<GeoJSON.Feature[]>();

    public closed = output();
    public readonly resources = inject(ResourcesService);

    private readonly router = inject(Router);
    private readonly searchResultsProvider = inject(SearchResultsProvider);

    /** The points of the cluster as search results, so they are listed with their photo the way the search lists them */
    public readonly results = computed(() => {
        const language = this.resources.getCurrentLanguageCodeSimplified();
        return this.features().map(feature => this.searchResultsProvider.toSearchResultsPointOfInterest(feature, language));
    });

    public open(result: SearchResultsPointOfInterest) {
        this.closed.emit();
        this.router.navigate([RouteStrings.POI, result.source, result.id],
            { queryParams: { language: this.resources.getCurrentLanguageCodeSimplified() } });
    }
}
