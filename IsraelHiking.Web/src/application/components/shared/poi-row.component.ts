import { Component, computed, inject, input, signal } from "@angular/core";
import { NgClass } from "@angular/common";

import { HighlightedTextComponent } from "./highlighted-text.component";
import { DistancePipe } from "../../pipes/distance.pipe";
import { ResourcesService } from "../../services/resources.service";
import { ImageAttributionService } from "../../services/image-attribution.service";
import type { SearchResultsPointOfInterest } from "../../models";

/**
 * A place as a row of its icon, its name, with a searched term marked, and the place it is in, the way the search and
 * the list of a cluster on the map show the places they hold. The icon stays on the thumbnail, in a glow of the surface color that keeps it readable over any photo, as a photo
 * alone does not tell a stream from a hike.
 */
@Component({
    selector: "poi-row",
    templateUrl: "./poi-row.component.html",
    imports: [NgClass, HighlightedTextComponent, DistancePipe]
})
export class PoiRowComponent {

    /** Three times the size the row shows it at, for a sharp image on a dense screen */
    private static readonly THUMBNAIL_SIZE = 120;

    public readonly result = input.required<SearchResultsPointOfInterest>();
    public readonly searchTerm = input<string>("");
    public readonly distance = input<number | null>(null);

    /**
     * Whether the thumbnail may start loading. It is left out of the results of a prefix, so that typing does not
     * fire a burst of image requests on every keystroke.
     */
    public readonly loadThumbnail = input(false);

    /** A thumbnail shows only once it arrived, so a slow network shows the icon rather than an empty frame */
    public readonly isThumbnailLoaded = signal(false);

    public readonly resources = inject(ResourcesService);

    private readonly imageAttributionService = inject(ImageAttributionService);

    /** The few images whose host can not resize them are loaded in full size, rather than left out */
    public readonly thumbnailUrl = computed(() => {
        const image = this.result().image;
        return this.imageAttributionService.isValidImageUrl(image) ? this.resources.getResizedImageUrl(image, PoiRowComponent.THUMBNAIL_SIZE) : null;
    });

    /**
     * The part of the display name that follows the title, which the server builds as "Title, Container, Country".
     * Any other display name, such as the typed text of a coordinates result, has none.
     */
    public readonly containerAndCountry = computed(() => {
        const { title, displayName } = this.result();
        const titlePrefix = title + ", ";
        return displayName.startsWith(titlePrefix) ? displayName.substring(titlePrefix.length) : "";
    });

    /** The display name as a whole when it is not one the server built, see {@link containerAndCountry} */
    public readonly title = computed(() => this.containerAndCountry() ? this.result().title : this.result().displayName);

    /** The theme's text color takes the place of black, which the icons of coordinates, caves and others have */
    public readonly iconColor = computed(() => {
        const color = this.result().iconColor;
        return color === "black" || color === "#000000" || color === "#000" ? "var(--mat-sys-on-surface)" : color;
    });
}
