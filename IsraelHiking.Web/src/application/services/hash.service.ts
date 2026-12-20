import { computed, inject, Service } from "@angular/core";
import { Location } from "@angular/common";
import { HttpParams } from "@angular/common/http";
import { NavigationEnd, Router } from "@angular/router";
import { Store } from "@ngxs/store";
import { filter, skip } from "rxjs";

import { Urls } from "../urls";
import { MapService } from "./map.service";
import { SidebarService } from "./sidebar.service";
import { DataContainerService } from "./data-container.service";
import { ShareUrlsService } from "./share-urls.service";
import { LayersService } from "./layers.service";
import { SetFileUrlAndBaseLayerAction, SetShareUrlAction, SetUrlAction } from "../reducers/in-memory.reducer";
import type { ApplicationState, LatLngAltTime, LayerData, LocationState, RoutingType } from "../models";

export type PoiRouteUrlInfo = {
    source: string;
    id: string;
    language: string;
    editMode: boolean;
};

export const getIdFromLatLng = (latLng: LatLngAltTime): string => latLng.lat.toFixed(6) + "_" + latLng.lng.toFixed(6);

export class RouteStrings {
    public static readonly MAP = "map";
    public static readonly SHARE = "share";
    public static readonly URL = "url";
    public static readonly POI = "poi";

    public static readonly ROUTE_MAP = `/${RouteStrings.MAP}`;
    public static readonly ROUTE_SHARE = `/${RouteStrings.SHARE}`;
    public static readonly ROUTE_URL = `/${RouteStrings.URL}`;
    public static readonly ROUTE_POI = `/${RouteStrings.POI}`;
    public static readonly ROUTE_SHARES = "/shares";
    public static readonly ROUTE_PUBLIC_ROUTES = "/public-routes";
    public static readonly ROUTE_OFFLINE_MANAGEMENT = "/offline-management";
    public static readonly ROUTE_TRACES = "/traces";
    public static readonly ROUTE_SETTINGS = "/settings";
    public static readonly COORDINATES = "Coordinates";

    public static readonly LANGUAGE = "language";
    public static readonly EDIT = "edit";
    public static readonly HIGHLIGHT = "highlight";
    public static readonly USER = "user";
}

@Service()
export class HashService {

    private static readonly PERSICION = 4;
    private static readonly HIGH_PERSICION = 6;
    private static readonly ZOOM_PERSICION = 2;
    private static readonly ROUTING_TYPES: RoutingType[] = ["Hike", "Bike", "4WD", "None"];

    private static readonly ROUTE_ROOT = "/";
    private static readonly ROUTE_ROUTE = "/route";
    private static readonly ROUTE_LAYER = "/layer";
    private static readonly BASE_LAYER = "baselayer";

    private static readonly POINTS = "points";
    private static readonly TYPE = "type";
    private static readonly NAME = "name";
    private static readonly KEY = "key";
    private static readonly ADDRESS = "address";
    private static readonly MAX_ZOOM = "maxzoom";
    private static readonly MIN_ZOOM = "minzoom";
    private static readonly OPACITY = "opacity";
    private static readonly IS_OVERLAY = "isoverlay";

    private readonly router = inject(Router);
    private readonly location = inject(Location);
    private readonly mapService = inject(MapService);
    private readonly sidebarService = inject(SidebarService);
    private readonly dataContainerService = inject(DataContainerService);
    private readonly shareUrlsService = inject(ShareUrlsService);
    private readonly layersService = inject(LayersService);
    private readonly store = inject(Store);
    private readonly inMemoryState = this.store.selectSignal((s: ApplicationState) => s.inMemoryState);
    private readonly selectedBaseLayerKey = this.store.selectSignal((s: ApplicationState) => s.layersState.selectedBaseLayerKey);
    private readonly locationState = this.store.selectSignal((s: ApplicationState) => s.locationState);

    /**
     * The address of what the map shows - the opened file, the share or the location - for a link to keep pointing at
     * it as it changes.
     */
    public readonly href = computed(() => {
        const inMemoryState = this.inMemoryState();
        if (inMemoryState.fileUrl != null) {
            const urlTree = this.router.createUrlTree([RouteStrings.URL, inMemoryState.fileUrl], {
                queryParams: {
                    [HashService.BASE_LAYER]: this.selectedBaseLayerKey()
                }
            });
            return Urls.baseAddress + urlTree.toString();
        }
        if (inMemoryState.shareUrl != null) {
            return this.shareUrlsService.getFullUrlFromShareId(inMemoryState.shareUrl.id);
        }
        return this.toMapAddress(this.locationState());
    });

    constructor() {
        this.router.events.pipe(
            filter(event => event instanceof NavigationEnd)
        ).subscribe(() => {
            const tree = this.router.parseUrl(this.router.url);
            this.store.dispatch(new SetUrlAction(this.router.url));
            const segments = tree.root.children.primary?.segments ?? [];
            const queryParams = tree.queryParams;
            if (this.router.url.startsWith(RouteStrings.ROUTE_MAP + "/")) {
                if (segments.length >= 4) {
                    this.mapService.flyTo({
                        lng: +segments[segments.length - 1].path,
                        lat: +segments[segments.length - 2].path
                    }, +segments[segments.length - 3].path - 1);
                }
            } else if (this.router.url.startsWith(RouteStrings.ROUTE_SHARE + "/")) {
                if (segments.length >= 2) {
                    this.dataContainerService.setShareUrlAfterNavigation(segments[1].path);
                }
            } else if (this.router.url.startsWith(RouteStrings.ROUTE_URL + "/")) {
                this.dataContainerService.setFileUrlAfterNavigation(segments[1].path,
                    queryParams[HashService.BASE_LAYER]);
            } else if (this.router.url.startsWith(RouteStrings.ROUTE_POI + "/")) {
                this.sidebarService.show("public-poi");
            } else if (this.router.url.startsWith(HashService.ROUTE_LAYER)) {
                this.layersService.addLayerAfterNavigation({
                    key: queryParams[HashService.KEY],
                    address: decodeURIComponent(queryParams[HashService.ADDRESS]),
                    minZoom: +queryParams[HashService.MIN_ZOOM],
                    maxZoom: +queryParams[HashService.MAX_ZOOM],
                    opacity: +queryParams[HashService.OPACITY]
                }, queryParams[HashService.IS_OVERLAY] === "true");
                this.sidebarService.show("layers");
                this.resetAddressbar();
            } else if (this.router.url.startsWith(HashService.ROUTE_ROUTE + "?")) {
                this.dataContainerService.addRouteAfterNavigation(
                    HashService.getLatLngsFromPoints(queryParams[HashService.POINTS]),
                    HashService.getRoutingType(queryParams[HashService.TYPE]),
                    queryParams[HashService.NAME] ?? null);
                this.resetAddressbar();
            } else if (this.router.url === HashService.ROUTE_ROOT) {
                this.store.dispatch(new SetFileUrlAndBaseLayerAction(null, null));
                this.store.dispatch(new SetShareUrlAction(null));
                this.sidebarService.hide();
            }
        });
    }

    /** Reads the `lat,lng;lat,lng` points of a `/route` link, or none at all when one of them is not a valid point. */
    private static getLatLngsFromPoints(points: string | undefined): LatLngAltTime[] {
        const latlngs = (points ?? "").split(";").filter(point => point.trim() !== "").map(point => {
            const [lat, lng] = point.split(",").map(value => value.trim() === "" ? NaN : +value);
            return { lat, lng };
        });
        return latlngs.every(({ lat, lng }) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180) ? latlngs : [];
    }

    /** The routing type a `/route` link names, ignoring case, or null when it names none. */
    private static getRoutingType(type: string | undefined): RoutingType | null {
        return HashService.ROUTING_TYPES.find(routingType => routingType.toLowerCase() === type?.toLowerCase()) ?? null;
    }

    public initialize(): void {
        this.store.select((state: ApplicationState) => state.inMemoryState.fileUrl).pipe(skip(1)).subscribe(() => {
            this.resetAddressbar();
        });
        this.store.select((state: ApplicationState) => state.inMemoryState.shareUrl).pipe(skip(1)).subscribe(() => {
            this.resetAddressbar();
        });
        this.store.select((state: ApplicationState) => state.poiState.selectedPointOfInterest).pipe(skip(1)).subscribe(() => {
            this.resetAddressbar();
        });
        this.store.select((state: ApplicationState) => state.locationState).pipe(skip(1)).subscribe(() => {
            this.resetAddressbar();
        });
    }

    /**
     * Writes the map position into the address bar without navigating while already on the map, as a navigation to
     * it would fly the map back to where it was when the address was written - midway, when that was the `moveend` of
     * an animation another one cut off. Arriving at the map from another address is still a navigation, so the router
     * knows it left that address and does not ignore going back to it.
     */
    private resetAddressbar(): void {
        if (this.sidebarService.viewName === "public-poi") {
            return;
        }
        if (this.router.url.includes(RouteStrings.ROUTE_SHARES)) {
            return;
        }
        if (this.router.url.includes(RouteStrings.ROUTE_OFFLINE_MANAGEMENT)) {
            return;
        }
        if (this.router.url.includes(RouteStrings.ROUTE_TRACES)) {
            return;
        }
        if (this.router.url.includes(RouteStrings.ROUTE_PUBLIC_ROUTES)) {
            return;
        }

        const inMemoryState = this.store.selectSnapshot((s: ApplicationState) => s.inMemoryState);
        if (inMemoryState.shareUrl) {
            this.router.navigate([RouteStrings.ROUTE_SHARE, inMemoryState.shareUrl.id], { replaceUrl: true });
            return;
        }
        if (inMemoryState.fileUrl) {
            const queryParams: Record<string, string> = {};
            if (inMemoryState.baseLayer) {
                queryParams[HashService.BASE_LAYER] = inMemoryState.baseLayer;
            }
            this.router.navigate([RouteStrings.ROUTE_URL, inMemoryState.fileUrl],
                { queryParams, replaceUrl: true });
            return;
        }
        if (this.mapService.isMoving()) {
            return;
        }
        const location = this.store.selectSnapshot((s: ApplicationState) => s.locationState);
        const mapUrlSegments = [
            RouteStrings.ROUTE_MAP,
            (location.zoom + 1).toFixed(HashService.ZOOM_PERSICION),
            location.latitude.toFixed(HashService.PERSICION),
            location.longitude.toFixed(HashService.PERSICION)
        ];
        if (this.router.url.startsWith(RouteStrings.ROUTE_MAP + "/")) {
            this.location.replaceState(mapUrlSegments.join("/"));
            return;
        }
        this.router.navigate(mapUrlSegments, { replaceUrl: true });
    }

    public getMapAddress() {
        return this.toMapAddress(this.store.selectSnapshot((s: ApplicationState) => s.locationState));
    }

    private toMapAddress(location: LocationState) {
        const urlTree = this.router.createUrlTree([RouteStrings.MAP,
            (location.zoom + 1).toFixed(HashService.ZOOM_PERSICION),
            location.latitude.toFixed(HashService.HIGH_PERSICION),
            location.longitude.toFixed(HashService.HIGH_PERSICION)]
        );
        return Urls.baseAddress + urlTree.toString();
    }

    public getFullUrlFromLatLng(latlng: LatLngAltTime) {
        return this.getFullUrlFromPoiId({
            id: getIdFromLatLng(latlng),
            source: RouteStrings.COORDINATES,
            language: null,
            editMode: false
        });
    }

    public getFullUrlFromPoiId(poiSourceAndId: PoiRouteUrlInfo) {
        const urlTree = this.router.createUrlTree([RouteStrings.POI, poiSourceAndId.source, poiSourceAndId.id],
            { queryParams: { language: poiSourceAndId.language } });
        return Urls.baseAddress + urlTree.toString();
    }

    /**
     * The link that adds a layer to the map of whoever opens it. The address is encoded once more than a query param
     * needs, as it always has been, so links shared before keep opening.
     */
    public getFullUrlFromLayer(layerData: LayerData, isOverlay: boolean): string {
        const httpParams = new HttpParams()
            .set(HashService.KEY, layerData.key)
            .set(HashService.ADDRESS, encodeURIComponent(layerData.address))
            .set(HashService.MAX_ZOOM, layerData.maxZoom)
            .set(HashService.MIN_ZOOM, layerData.minZoom)
            .set(HashService.OPACITY, layerData.opacity)
            .set(HashService.IS_OVERLAY, isOverlay);
        return Urls.baseAddress + HashService.ROUTE_LAYER + "?" + httpParams.toString();
    }
}
