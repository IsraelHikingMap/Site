import { Component, inject, OnDestroy, ViewEncapsulation, signal, computed } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Dir } from "@angular/cdk/bidi";
import { FormsModule } from "@angular/forms";
import { Router, NavigationEnd } from "@angular/router";
import { filter, skip } from "rxjs";
import { Store } from "@ngxs/store";

import { PublicPointOfInterestEditComponent } from "./public-poi-edit.component";
import { PublicPoiViewComponent } from "../../../../shared/public-poi-view.component";
import { ActionButtonComponent } from "../../../../shared/action-button.component";
import { AnalyticsDirective } from "../../../../../directives/analytics.directive";
import { ResourcesService } from "../../../../../services/resources.service";
import { PoiService } from "../../../../../services/poi.service";
import { MapeakTitleService } from "../../../../../services/mapeak-title.service";
import { ToastService } from "../../../../../services/toast.service";
import { RouteStrings, PoiRouteUrlInfo } from "../../../../../services/hash.service";
import { SelectedRouteService } from "../../../../../services/selected-route.service";
import { MapService } from "../../../../../services/map.service";
import { SpatialHelper } from "../../../../../services/spatial.helper";
import { SidebarService } from "../../../../../services/sidebar.service";
import { NavigateHereService } from "../../../../../services/navigate-here.service";
import { TranslationService } from "../../../../../services/translation.service";
import { AddPrivatePoiAction } from "../../../../../reducers/routes.reducer";
import { SetSelectedPoiAction } from "../../../../../reducers/poi.reducer";
import { GeoJSONUtils } from "../../../../../services/geojson-utils";
import type {
    LinkData,
    ApplicationState,
    EditablePublicPointData
} from "../../../../../models";
import { cloneDeep } from "lodash-es";
import type { Immutable } from "immer";

@Component({
    selector: "public-poi-sidebar",
    templateUrl: "./public-poi-sidebar.component.html",
    encapsulation: ViewEncapsulation.None,
    imports: [Dir, AnalyticsDirective, PublicPointOfInterestEditComponent, FormsModule, ActionButtonComponent, PublicPoiViewComponent]
})
export class PublicPoiSidebarComponent implements OnDestroy {
    public readonly isLoading = signal(true);
    private readonly urls = signal<string[]>([]);
    public readonly osmEditableInfo = signal<EditablePublicPointData>(undefined);
    public readonly fullFeature = signal<GeoJSON.Feature>(undefined);

    private readonly editMode = signal<boolean>(undefined);

    public readonly resources = inject(ResourcesService);

    private readonly titleService = inject(MapeakTitleService);
    private readonly router = inject(Router);
    private readonly poiService = inject(PoiService);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly toastService = inject(ToastService);
    private readonly mapService = inject(MapService);
    private readonly sidebarService = inject(SidebarService);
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

    public readonly isRoute = computed(() => this.fullFeature() && (this.fullFeature().geometry.type === "LineString" ||
        this.fullFeature().geometry.type === "MultiLineString"));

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

    private async fillUiWithData(data: PoiRouteUrlInfo) {
        try {
            const feature = await this.poiService.getBasicInfo(data.id, data.source, data.language);
            if (this.getRouteUrlInfo().id !== data.id) {
                return;
            }
            let clonedFeature = cloneDeep(feature);
            this.osmEditableInfo.set(await this.poiService.createEditableDataAndMerge(clonedFeature));
            this.store.dispatch(new SetSelectedPoiAction(clonedFeature));

            this.initFromFeature(clonedFeature);
            if (data.source === "OSM") {
                clonedFeature = cloneDeep(clonedFeature); // dispatch is making this object immutable
                await this.poiService.updateExtendedInfo(clonedFeature, data.language);
                if (this.getRouteUrlInfo().id !== data.id) {
                    return;
                }
                this.store.dispatch(new SetSelectedPoiAction(clonedFeature));
                this.initFromFeature(clonedFeature);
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

    private initFromFeature(feature: Immutable<GeoJSON.Feature>) {
        this.fullFeature.set(feature as GeoJSON.Feature);
        this.urls.set(GeoJSONUtils.getUrls(feature));
        this.titleService.set(this.getTitle());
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
            title: this.getTitle(),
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
                text: this.getTitle(),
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

    private getTitle(): string {
        return GeoJSONUtils.getTitle(this.fullFeature(), this.resources.getCurrentLanguageCodeSimplified());
    }
}
