import { Component, booleanAttribute, computed, inject, input, signal } from "@angular/core";
import { NgClass } from "@angular/common";

import { HighlightedTextComponent } from "../highlighted-text.component";
import { DistancePipe } from "../../../pipes/distance.pipe";
import { ResourcesService } from "../../../services/resources.service";
import type { SearchResultsPointOfInterest } from "../../../models";

/**
 * A place found by the search, as a row of its icon, its name with the searched term marked, and the place it is in.
 * The icon stays on the thumbnail, in a glow of the surface color that keeps it readable over any photo, as a photo
 * alone does not tell a stream from a hike.
 */
@Component({
    selector: "search-results-row",
    templateUrl: "./search-results-row.component.html",
    imports: [NgClass, HighlightedTextComponent, DistancePipe]
})
export class SearchResultsRowComponent {

    /** Three times the size the row shows it at, for a sharp image on a dense screen */
    private static readonly THUMBNAIL_SIZE = 120;

    public readonly result = input.required<SearchResultsPointOfInterest>();
    public readonly searchTerm = input<string>("");
    public readonly distance = input<number | null>(null);

    /** A place picked in an earlier search, marked by a clock rather than by what kind of place it is */
    public readonly isRecent = input(false, { transform: booleanAttribute });

    /**
     * Whether the thumbnail may start loading. It is left out of the results of a prefix, so that typing does not
     * fire a burst of image requests on every keystroke.
     */
    public readonly loadThumbnail = input(false);

    /** A thumbnail shows only once it arrived, so a slow network shows the icon rather than an empty frame */
    public readonly isThumbnailLoaded = signal(false);

    public readonly resources = inject(ResourcesService);

    public readonly thumbnailUrl = computed(() => {
        const image = this.result().image;
        return this.resources.canResizeImage(image) ? this.resources.getResizedImageUrl(image, SearchResultsRowComponent.THUMBNAIL_SIZE) : null;
    });

    /**
     * The server builds the display name as "Title, Container, Country", which is split into the title and the
     * place it is in. Any other display name, such as the typed text of a coordinates result, is the title as a whole.
     */
    public readonly lines = computed(() => {
        const result = this.result();
        const titlePrefix = result.title + ", ";
        return result.displayName.startsWith(titlePrefix)
            ? { title: result.title, subtitle: result.displayName.substring(titlePrefix.length) }
            : { title: result.displayName, subtitle: "" };
    });

    /** The theme's text color takes the place of black, which the icons of coordinates, caves and others have */
    public readonly iconColor = computed(() => {
        const color = this.result().iconColor;
        return color === "black" || color === "#000000" || color === "#000" ? "var(--mat-sys-on-surface)" : color;
    });
}
