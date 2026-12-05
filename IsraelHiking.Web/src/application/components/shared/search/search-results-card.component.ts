import { Component, input } from "@angular/core";
import { NgClass } from "@angular/common";

import { DistancePipe } from "../../../pipes/distance.pipe";
import type { SearchResultsPointOfInterest } from "../../../models";

/**
 * A place near the map center, as a card of its image and name, offered before anything is typed. Its icon sits on
 * the image the way the map marks the place, white with the icon in its color, as an image alone does not tell a
 * stream from a hike.
 */
@Component({
    selector: "search-results-card",
    templateUrl: "./search-results-card.component.html",
    imports: [NgClass, DistancePipe],
    host: { class: "flex flex-col" }
})
export class SearchResultsCardComponent {
    public readonly result = input.required<SearchResultsPointOfInterest>();

    /** The card's image, which the search loads ahead of time to show only the places whose image arrived */
    public readonly imageUrl = input.required<string>();
    public readonly distance = input<number | null>(null);
}
