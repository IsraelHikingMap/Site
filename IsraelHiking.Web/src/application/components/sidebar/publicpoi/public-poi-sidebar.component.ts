import { Component, inject, OnDestroy, ViewEncapsulation, signal, computed } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Dir } from "@angular/cdk/bidi";
import { NgClass } from "@angular/common";
import { MatIconButton } from "@angular/material/button";
import { MatTooltip } from "@angular/material/tooltip";
import { MatMenu, MatMenuItem } from "@angular/material/menu";
import { CdkCopyToClipboard } from "@angular/cdk/clipboard";
import { MatProgressSpinner } from "@angular/material/progress-spinner";
import { MatDivider } from "@angular/material/divider";
import { MatNavList, MatListItem, MatListItemAvatar, MatListItemTitle, MatListItemMeta } from "@angular/material/list";
import { FormsModule } from "@angular/forms";
import { Router, NavigationEnd } from "@angular/router";
import { Share } from "@capacitor/share";
import { filter, skip } from "rxjs";
import { Store } from "@ngxs/store";

import { PublicPointOfInterestEditComponent } from "./public-poi-edit.component";
import { ImageScrollerComponent } from "./image-scroller.component";
import { DescriptionComponent } from "../../description.component";
import { BottomSheetHeaderComponent } from "../../bottom-sheet-header.component";
import { ActionButtonComponent } from "../../action-button.component";
import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { DistancePipe } from "../../../pipes/distance.pipe";
import { ResourcesService } from "../../../services/resources.service";
import { PoiService, PoiSocialLinks } from "../../../services/poi.service";
import { ImageAttributionService } from "../../../services/image-attribution.service";
import { MapeakTitleService } from "../../../services/mapeak-title.service";
import { ToastService } from "../../../services/toast.service";
import { RouteStrings, PoiRouteUrlInfo } from "../../../services/hash.service";
import { SelectedRouteService } from "../../../services/selected-route.service";
import { MapService } from "../../../services/map.service";
import { SpatialHelper } from "../../../services/spatial.helper";
import { RunningContextService } from "../../../services/running-context.service";
import { SidebarService } from "../../../services/sidebar.service";
import { NavigateHereService } from "../../../services/navigate-here.service";
import { OsmAddressesService } from "../../../services/osm-addresses.service";
import { TranslationService } from "../../../services/translation.service";
import { AddPrivatePoiAction } from "../../../reducers/routes.reducer";
import { SetSelectedPoiAction } from "../../../reducers/poi.reducer";
import { GeoJSONUtils } from "../../../services/geojson-utils";
import type {
    LinkData,
    ApplicationState,
    EditablePublicPointData
} from "../../../models";
import { cloneDeep } from "lodash-es";
import type { Immutable } from "immer";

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
    { domain: "nakeb.co.il", imageUrl: "https://www.nakeb.co.il/static/images/hikes/logo_1000x667.jpg" },
    { domain: "wikidata.org", imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/f/ff/Wikidata-logo.svg/120px-Wikidata-logo.svg.png" },
    { domain: "wikipedia.org", imageUrl: "https://upload.wikimedia.org/wikipedia/en/thumb/8/80/Wikipedia-logo-v2.svg/120px-Wikipedia-logo-v2.svg.png" }
];

@Component({
    selector: "public-poi-sidebar",
    templateUrl: "./public-poi-sidebar.component.html",
    encapsulation: ViewEncapsulation.None,
    imports: [Dir, MatIconButton, AnalyticsDirective, MatTooltip, MatMenu, MatMenuItem, CdkCopyToClipboard, MatProgressSpinner, PublicPointOfInterestEditComponent, FormsModule, NgClass, MatDivider, ImageScrollerComponent, DistancePipe, DescriptionComponent, MatNavList, MatListItem, MatListItemAvatar, MatListItemTitle, MatListItemMeta, ActionButtonComponent, BottomSheetHeaderComponent]
})
export class PublicPoiSidebarComponent implements OnDestroy {
    public readonly isLoading = signal(true);
    public readonly sourceImageUrls = signal<SourceImageUrlPair[]>(undefined);
    public readonly shareLinks = signal({} as PoiSocialLinks);
    public readonly length = signal<number>(null);
    public readonly title = signal("");
    public readonly imagesUrls = signal<string[]>([]);
    private readonly urls = signal<string[]>([]);
    public readonly osmEditableInfo = signal<EditablePublicPointData>(undefined);
    public readonly fullFeature = signal<GeoJSON.Feature>(undefined);

    private readonly editMode = signal<boolean>(undefined);

    public readonly resources = inject(ResourcesService);

    private readonly titleService = inject(MapeakTitleService);
    private readonly router = inject(Router);
    private readonly poiService = inject(PoiService);
    private readonly imageAttributionService = inject(ImageAttributionService);
    private readonly osmAddressesService = inject(OsmAddressesService);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly toastService = inject(ToastService);
    private readonly mapService = inject(MapService);
    private readonly sidebarService = inject(SidebarService);
    private readonly runningContextSerivce = inject(RunningContextService);
    private readonly navigateHereService = inject(NavigateHereService);
    private readonly translationService = inject(TranslationService);
    private readonly store = inject(Store);

    private readonly userInfo = this.store.selectSignal((state: ApplicationState) => state.userState.userInfo);

    public readonly isHideEditMode = computed(() => {
        const isLoggedOut = this.userInfo() == null;
        return isLoggedOut ||
            !this.fullFeature() ||
            !this.isEditable() ||
            this.editMode();
    });

    public readonly isEditMode = computed(() => this.editMode());

    public readonly isEditable = computed(() => this.fullFeature() && this.fullFeature().properties.poiSource === "OSM");

    public readonly isShowSeeAlso = computed(() => this.fullFeature() && this.fullFeature().properties.poiSource !== RouteStrings.COORDINATES && (this.sourceImageUrls().length > 0 || this.getElementOsmAddress() != null));

    public readonly isRoute = computed(() => this.fullFeature() && (this.fullFeature().geometry.type === "LineString" ||
        this.fullFeature().geometry.type === "MultiLineString"));

    public readonly getUrl = computed(() => this.urls().find(u => !this.isBadWikipediaUrl(u)));

    constructor() {
        this.router.events.pipe(
            takeUntilDestroyed(),
            filter(event => event instanceof NavigationEnd && event.url.startsWith(RouteStrings.ROUTE_POI))
        ).subscribe(async () => {
            this.isLoading.set(true);
            await this.initOrUpdate();
        });
        this.store.select((state: ApplicationState) => state.configuration.language).pipe(takeUntilDestroyed(), skip(1)).subscribe(() => {
            const sourceIdAndLanguage = this.getRouteUrlInfo();
            const queryParams: Record<string, string | boolean> = {
                [RouteStrings.LANGUAGE]: this.resources.getCurrentLanguageCodeSimplified()
            }; // this is needed for the crawler to get the right language
            if (sourceIdAndLanguage.editMode) {
                queryParams.edit = true;
            }
            this.router.navigate([RouteStrings.ROUTE_POI, sourceIdAndLanguage.source, sourceIdAndLanguage.id], { queryParams });
        });
        this.initOrUpdate();
    }

    private getRouteUrlInfo(): PoiRouteUrlInfo {
        const parsed = this.router.parseUrl(this.router.url);
        return {
            source: parsed.root.children.primary.segments[1].path,
            id: parsed.root.children.primary.segments[2]?.path,
            language: parsed.queryParams[RouteStrings.LANGUAGE],
            editMode: parsed.queryParams[RouteStrings.EDIT] === "true"
        }
    }

    private async initOrUpdate() {

        const routeUrlInfo = this.getRouteUrlInfo();
        await this.fillUiWithData(routeUrlInfo);
        // change this only after we get the full data
        // so that the edit dialog will have all the necessary data to decide
        this.editMode.set(routeUrlInfo.editMode);
    }

    public ngOnDestroy() {
        this.titleService.clear();
        if (this.fullFeature()) {
            this.store.dispatch(new SetSelectedPoiAction(null));
        }
    }

    public isApp(): boolean {
        return this.runningContextSerivce.isCapacitor;
    }

    private async fillUiWithData(data: PoiRouteUrlInfo) {
        try {
            const feature = await this.poiService.getBasicInfo(data.id, data.source, data.language);
            if (this.getRouteUrlInfo().id !== data.id) {
                return;
            }
            let clonedFeature = cloneDeep(feature);
            this.osmEditableInfo.set(await this.poiService.createEditableDataAndMerge(clonedFeature));
            this.store.dispatch(new SetSelectedPoiAction(clonedFeature));

            await this.initFromFeature(clonedFeature);
            if (data.source === "OSM") {
                clonedFeature = cloneDeep(clonedFeature); // dispatch is making this object immutable
                await this.poiService.updateExtendedInfo(clonedFeature, data.language);
                if (this.getRouteUrlInfo().id !== data.id) {
                    return;
                }
                this.store.dispatch(new SetSelectedPoiAction(clonedFeature));
                await this.initFromFeature(clonedFeature);
            }
            const bounds = SpatialHelper.getBoundsForFeature(clonedFeature);
            this.mapService.fitBounds(bounds, 100, { top: 100, left: 50, bottom: window.innerHeight / 2, right: 50 });
            if (data.source === RouteStrings.COORDINATES) {
                this.fullFeature.set(null);
                this.close();
            }
        } catch {
            this.toastService.warning(this.resources.unableToFindPoi);
            this.close();
        } finally {
            this.isLoading.set(false);
        }
    }

    private async initFromFeature(feature: Immutable<GeoJSON.Feature>) {
        this.fullFeature.set(feature as GeoJSON.Feature);
        this.sourceImageUrls.set(this.getSourceImageUrls(feature));
        this.shareLinks.set(this.poiService.getPoiSocialLinks(feature));
        this.imagesUrls.set(await this.imageAttributionService.getImagesThatHaveAttribution(feature));
        this.urls.set(GeoJSONUtils.getUrls(feature));
        this.length.set(this.poiService.getLengthInMeters(feature));
        const language = this.resources.getCurrentLanguageCodeSimplified();
        this.titleService.set(GeoJSONUtils.getTitle(feature, language));
        this.title.set(GeoJSONUtils.getTitle(feature, language));
    }

    private getSourceImageUrls(feature: Immutable<GeoJSON.Feature>): SourceImageUrlPair[] {
        return GeoJSONUtils.getUrls(feature).filter(url => !this.isBadWikipediaUrl(url)).map(url => {
            const domain = new URL(url).hostname;
            const label = domain.replace(/^www\./, "");
            const knownSource = SOURCE_IMAGE_URL_BY_DOMAIN.find(s => url.includes(s.domain));
            if (knownSource) {
                return { url, label, imageUrl: knownSource.imageUrl };
            }
            return { url, label, imageUrl: `https://www.google.com/s2/favicons?domain=${domain}&sz=128` };
        });
    }

    public setEditMode() {
        const isLoggedOut = this.userInfo() == null;
        if (isLoggedOut) {
            this.toastService.info(this.resources.loginRequired);
            return;
        }
        this.router.navigate([RouteStrings.ROUTE_POI, this.fullFeature().properties.poiSource, this.fullFeature().properties.identifier],
            { queryParams: { edit: true } });
    }

    public getIcon() {
        if (!this.isEditable()) {
            return this.fullFeature().properties.poiIcon;
        }
        return "icon-camera";
    }

    public async convertToRoute() {
        this.selectedRouteService.convertToRoute(this.fullFeature(), this.translationService.getBestDescription(this.fullFeature()));
        this.close();
        const bounds = SpatialHelper.getBoundsForFeature(this.fullFeature());
        await this.mapService.fitBounds(bounds);
    }

    public addPointToRoute() {
        const selectedRoute = this.selectedRouteService.getOrCreateSelectedRoute();
        const urls = this.getLinkDataUrls();
        this.store.dispatch(new AddPrivatePoiAction(selectedRoute.id, {
            id: this.fullFeature().properties.identifier,
            latlng: GeoJSONUtils.getLocation(this.fullFeature()),
            title: this.title(),
            description: this.translationService.getBestDescription(this.fullFeature()),
            type: this.fullFeature().properties.poiIcon.replace("icon-", ""),
            urls
        }));
        this.close();
    }

    public navigateHere() {
        const location = GeoJSONUtils.getLocation(this.fullFeature());
        const title = GeoJSONUtils.getTitle(this.fullFeature(), this.resources.getCurrentLanguageCodeSimplified());
        this.navigateHereService.addNavigationSegment(location, title);
        this.close();
    }

    private getLinkDataUrls(): LinkData[] {
        const urls: LinkData[] = [];
        for (const url of this.urls()) {
            urls.push({
                mimeType: "text/html",
                text: this.title(),
                url
            });
        }
        if (!this.fullFeature()) {
            return urls;
        }
        const imageUrls = Object.keys(this.fullFeature().properties)
            .filter(k => k.startsWith("image"))
            .map(k => this.fullFeature().properties[k]);
        for (const imageUrl of imageUrls) {
            urls.push({
                mimeType: `image/${imageUrl.split(".").pop().replace("jpg", "jpeg")}`,
                text: "",
                url: imageUrl
            });
        }
        return urls;
    }

    public close() {
        this.sidebarService.hide();
    }

    public getElementOsmAddress(): string {
        if (!this.fullFeature()) {
            return null;
        }
        if (!this.isEditable()) {
            return null;
        }
        return this.osmAddressesService.getElementOsmAddress(this.fullFeature().properties.identifier);
    }

    public share() {
        Share.share({
            url: this.shareLinks().poiLink
        });
    }

    public hasUrl(): boolean {
        return this.getUrl() != null;
    }

    private isBadWikipediaUrl(url: string) {
        const language = this.resources.getCurrentLanguageCodeSimplified();
        return url == null || (url.includes("wikipedia") && !url.includes(language + ".wikipedia"));
    }
}
