import { Component, input } from "@angular/core";
import { NgClass } from "@angular/common";

import { DistancePipe } from "../../pipes/distance.pipe";
import type { SearchResultsPointOfInterest } from "../../models";

/**
 * A place as a tile of its image and name, the way the search offers the places near the map center. Its icon sits on
 * the image the way the map marks the place, white with the icon in its color, as an image alone does not tell a
 * stream from a hike.
 */
@Component({
    selector: "poi-tile",
    templateUrl: "./poi-tile.component.html",
    imports: [NgClass, DistancePipe],
    host: { class: "flex flex-col" }
})
export class PoiTileComponent {
    public readonly result = input.required<SearchResultsPointOfInterest>();

    /** The tile's image, which can be loaded ahead of time to show only the places whose image arrived */
    public readonly imageUrl = input.required<string>();
    public readonly distance = input<number | null>(null);
}
