import { Component, computed, inject, input, OnChanges, output, signal, SimpleChanges } from "@angular/core";
import { NgClass } from "@angular/common";
import { MatIconButton } from "@angular/material/button";
import { MatTooltip } from "@angular/material/tooltip";
import { MatMenu, MatMenuItem } from "@angular/material/menu";
import { MatDivider } from "@angular/material/divider";
import { MatProgressSpinner } from "@angular/material/progress-spinner";
import { MatNavList, MatListItem, MatListItemAvatar, MatListItemTitle, MatListItemMeta } from "@angular/material/list";
import { CdkCopyToClipboard } from "@angular/cdk/clipboard";
import { Dir } from "@angular/cdk/bidi";
import { Share } from "@capacitor/share";

import { ImageScrollerComponent } from "./image-scroller.component";
import { DescriptionComponent } from "./description.component";
import { BottomSheetHeaderComponent } from "./bottom-sheet-header.component";
import { ActionButtonComponent } from "./action-button.component";
import { PublicRouteDetailsComponent } from "./public-route-details.component";
import { AnalyticsDirective } from "../../directives/analytics.directive";
import { ResourcesService } from "../../services/resources.service";
import { PoiService } from "../../services/poi.service";
import { ImageAttributionService } from "../../services/image-attribution.service";
import { OsmAddressesService } from "../../services/osm-addresses.service";
import { RunningContextService } from "../../services/running-context.service";
import { RouteStrings } from "../../services/hash.service";
import { GeoJSONUtils } from "../../services/geojson-utils";
import type { PoiProperties } from "../../services/osm-tags.service";

export type SourceImageUrlPair = {
    imageUrl: string;
    url: string;
    label: string;
};

/**
 * The logos of the sources this site links to, since their favicon is either missing or too low quality.
 * Any other domain falls back to its favicon.
 */
const SOURCE_IMAGE_URL_BY_DOMAIN = [
    { domain: "kkl.org.il", imageUrl: "https://www.kkl.org.il/education/files/about/symbols/kkl_logo440.jpg" },
    { domain: "inature.info", imageUrl: "https://user-images.githubusercontent.com/3269297/37312048-2d6e7488-2652-11e8-9dbe-c1465ff2e197.png" },
    { domain: "ibt.org.il", imageUrl: "https://ibt.org.il/images/logo.png" },
    { domain: "jeepolog.com", imageUrl: "https://user-images.githubusercontent.com/3269297/64789191-97be4180-d57c-11e9-949a-7d16ce4a933d.png" },
    { domain: "nakeb.co.il", imageUrl: "https://www.nakeb.co.il/static/images/hikes/logo_1000x667.jpg" },
    { domain: "wikidata.org", imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/f/ff/Wikidata-logo.svg/120px-Wikidata-logo.svg.png" },
    { domain: "wikipedia.org", imageUrl: "https://upload.wikimedia.org/wikipedia/en/thumb/8/80/Wikipedia-logo-v2.svg/120px-Wikipedia-logo-v2.svg.png" }
];

/**
 * A public point of interest or route as plan and explore and find routes both show it - its title, images,
 * difficulty and length, description, share menu and the links to its sources. The screen showing it loads the
 * feature and projects its own actions, which come before the share button.
 */
@Component({
    selector: "public-poi-view",
    templateUrl: "./public-poi-view.component.html",
    imports: [Dir, NgClass, MatIconButton, MatTooltip, MatMenu, MatMenuItem, MatDivider, MatProgressSpinner, MatNavList, MatListItem, MatListItemAvatar, MatListItemTitle, MatListItemMeta, CdkCopyToClipboard, ImageScrollerComponent, DescriptionComponent, BottomSheetHeaderComponent, ActionButtonComponent, PublicRouteDetailsComponent, AnalyticsDirective]
})
export class PublicPoiViewComponent implements OnChanges {
    public readonly feature = input<GeoJSON.Feature>();
    public readonly loading = input(false);
    public readonly closed = output();
    /** The images whose attribution is known, which takes a request for those from wikimedia */
    public readonly images = signal<string[]>([]);

    public readonly resources = inject(ResourcesService);

    private readonly poiService = inject(PoiService);
    private readonly imageAttributionService = inject(ImageAttributionService);
    private readonly osmAddressesService = inject(OsmAddressesService);
    private readonly runningContextService = inject(RunningContextService);

    public readonly title = computed(() => this.feature() ? GeoJSONUtils.getTitle(this.feature(), this.resources.getCurrentLanguageCodeSimplified()) : "");

    public readonly url = computed(() => this.feature() ? GeoJSONUtils.getUrls(this.feature()).find(u => !this.isBadWikipediaUrl(u)) : null);

    public readonly shareLinks = computed(() => this.feature() ? this.poiService.getPoiSocialLinks(this.feature()) : null);

    /** The difficulty and length of a route, the length measured from its line when the tiles did not give it one */
    public readonly routeDetails = computed(() => {
        const feature = this.feature();
        const length = feature?.properties.poiLength ?? (feature ? this.poiService.getLengthInMeters(feature) : null);
        if (length == null && feature?.properties.poiDifficulty == null) {
            return null;
        }
        return { ...feature, properties: { ...feature.properties, poiLength: length } } as GeoJSON.Feature<GeoJSON.Point, PoiProperties>;
    });

    public readonly sourceImageUrls = computed<SourceImageUrlPair[]>(() => {
        if (!this.feature()) {
            return [];
        }
        return GeoJSONUtils.getUrls(this.feature()).filter(url => !this.isBadWikipediaUrl(url)).map(url => {
            const domain = new URL(url).hostname;
            const label = domain.replace(/^www\./, "");
            const knownSource = SOURCE_IMAGE_URL_BY_DOMAIN.find(s => url.includes(s.domain));
            return { url, label, imageUrl: knownSource?.imageUrl ?? `https://www.google.com/s2/favicons?domain=${domain}&sz=128` };
        });
    });

    public readonly isFromOsm = computed(() => this.feature()?.properties.poiSource === "OSM");

    public readonly osmAddress = computed(() => this.isFromOsm()
        ? this.osmAddressesService.getElementOsmAddress(this.feature().properties.identifier)
        : null);

    public readonly isShowSeeAlso = computed(() => this.feature() != null && this.feature().properties.poiSource !== RouteStrings.COORDINATES &&
        (this.sourceImageUrls().length > 0 || this.osmAddress() != null));

    public async ngOnChanges(changes: SimpleChanges<PublicPoiViewComponent>) {
        if (!changes.feature) {
            return;
        }
        const feature = this.feature();
        const images = feature ? await this.imageAttributionService.getImagesThatHaveAttribution(feature) : [];
        if (this.feature() === feature) {
            this.images.set(images);
        }
    }

    public isApp(): boolean {
        return this.runningContextService.isCapacitor;
    }

    public share() {
        Share.share({ url: this.shareLinks().poiLink });
    }

    private isBadWikipediaUrl(url: string) {
        const language = this.resources.getCurrentLanguageCodeSimplified();
        return url == null || (url.includes("wikipedia") && !url.includes(language + ".wikipedia"));
    }
}
