import { Component, input } from "@angular/core";

import { DistancePipe } from "../../../pipes/distance.pipe";
import type { SearchResultsPointOfInterest } from "../../../models";

/**
 * A place near the map center, as a card of its image and name, offered before anything is typed.
 */
@Component({
    selector: "search-results-card",
    templateUrl: "./search-results-card.component.html",
    imports: [DistancePipe],
    host: { class: "flex flex-col" }
})
export class SearchResultsCardComponent {
    public readonly result = input.required<SearchResultsPointOfInterest>();

    /** The card's image, which the search loads ahead of time to show only the places whose image arrived */
    public readonly imageUrl = input.required<string>();
    public readonly distance = input<number | null>(null);
}
