import { inject, Service } from "@angular/core";
import { Store } from "@ngxs/store";
import type { Immutable } from "immer";

import { LayersService } from "./layers.service";
import { ToastService } from "./toast.service";
import { FileService } from "./file.service";
import { ResourcesService } from "./resources.service";
import { ShareUrlsService } from "./share-urls.service";
import { SelectedRouteService } from "./selected-route.service";
import { MapService } from "./map.service";
import { RoutesFactory } from "./routes.factory";
import { RunningContextService } from "./running-context.service";
import { RoutingProvider } from "./routing.provider";
import { SpatialHelper } from "./spatial.helper";
import { BulkReplaceRoutesAction } from "../reducers/routes.reducer";
import { SetFileUrlAndBaseLayerAction } from "../reducers/in-memory.reducer";
import { SetSelectedRouteAction } from "../reducers/route-editing.reducer";
import { editableCopy } from "../reducers/editable-copy";
import { AVAILABLE_LANGUAGES } from "../reducers/initial-state";
import type { DataContainer, ApplicationState, LatLngAltTime, RouteData, RouteDataWithoutState, RoutingType } from "../models";

@Service()
export class DataContainerService {

    private readonly shareUrlsService = inject(ShareUrlsService);
    private readonly layersService = inject(LayersService);
    private readonly fileService = inject(FileService);
    private readonly resources = inject(ResourcesService);
    private readonly toastService = inject(ToastService);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly routesFactory = inject(RoutesFactory);
    private readonly mapService = inject(MapService);
    private readonly runningContextService = inject(RunningContextService);
    private readonly routingProvider = inject(RoutingProvider);
    private readonly store = inject(Store);

    public setData(dataContainer: Immutable<DataContainer>, keepCurrentRoutes: boolean, padding = 0) {
        let routesData: RouteData[] = [];
        for (const route of dataContainer.routes) {
            const routeToAdd = this.routesFactory.createRouteDataAddMissingFields(route, this.selectedRouteService.getLeastUsedColor());
            routesData.push(routeToAdd);
        }
        const selectedRouteId = routesData.length > 0 ? routesData[0].id : null; // the default is the first newly added route
        if (keepCurrentRoutes) {
            const currentRoutes = editableCopy(this.store.selectSnapshot((s: ApplicationState) => s.routes).present);
            routesData = [...currentRoutes, ...routesData];
        }
        this.routesFactory.regenerateDuplicateIds(routesData);
        this.store.dispatch(new BulkReplaceRoutesAction(routesData));
        if (selectedRouteId) {
            this.store.dispatch(new SetSelectedRouteAction(selectedRouteId));
        }

        if (dataContainer.northEast != null && dataContainer.southWest != null) {
            this.mapService.fitBounds({ northEast: dataContainer.northEast, southWest: dataContainer.southWest }, padding);
        }
    }

    public getContainerForRoutes(routes: Immutable<RouteDataWithoutState[]>): DataContainer {
        const layersContainer = this.layersService.getData();

        const bounds = this.mapService.getMapBounds();
        const container: DataContainer = {
            routes: editableCopy(routes),
            baseLayer: layersContainer.baseLayer,
            overlays: layersContainer.overlays,
            northEast: bounds.northEast,
            southWest: bounds.southWest
        };
        return container;
    }

    public isContainerEmpty(container: DataContainer): boolean {
        if (container.routes.length === 0) {
            return true;
        }
        if (container.routes[0].markers?.length > 0) {
            return false;
        }
        if (container.routes[0].segments.length === 0) {
            return true;
        }
        if (container.routes[0].segments[0].latlngs.length === 0) {
            return true;
        }
        return false;
    }

    public async setFileUrlAfterNavigation(url: string, baseLayer: string) {
        if (this.store.selectSnapshot((state: ApplicationState) => state.inMemoryState.fileUrl) === url) {
            return;
        }
        try {
            const data = await this.fileService.openFromUrl(url);
            this.store.dispatch(new SetFileUrlAndBaseLayerAction(url, baseLayer));
            this.setData(data, this.runningContextService.isCapacitor, 100);
            if (baseLayer && this.runningContextService.isIFrame) {
                this.layersService.selectBaseLayer(baseLayer.split("_").join(" "));
            }
        } catch {
            this.toastService.warning(this.resources.unableToLoadFromUrl);
        }
    }

    public async setShareUrlAfterNavigation(shareId: string, language?: string) {
        let shareUrl = this.shareUrlsService.getSelectedShareUrl();
        if (shareUrl && shareUrl.id === shareId) {
            return;
        }
        await this.setIFrameLanguage(language);
        try {
            shareUrl = await this.shareUrlsService.setShareUrlById(shareId);
            this.setData(shareUrl.dataContainer, this.runningContextService.isCapacitor);
            if (!this.runningContextService.isIFrame) {
                this.toastService.info(shareUrl.description, shareUrl.title);
            } else {
                this.layersService.selectBaseLayer(shareUrl.dataContainer.baseLayer.key);
            }
        } catch (ex) {
            this.shareUrlsService.setShareUrl(null);
            this.toastService.error(ex, this.resources.unableToLoadFromUrl);
        }
    }

    /** Sets the language a share embedded in an iframe asks for, as the iframe hides the menu to choose one from. */
    private async setIFrameLanguage(language: string | undefined) {
        const languageCode = AVAILABLE_LANGUAGES.find(l => l.code.split("-")[0] === language)?.code;
        if (languageCode && this.runningContextService.isIFrame) {
            await this.resources.setLanguage(languageCode);
        }
    }

    /**
     * Adds the route of a `/route` link, routed between its points the same way drawing them on the map does, so that
     * a link written by hand or by an AI tool only has to list the points the route passes through. A link that names
     * no routing type is routed the way the user routes.
     */
    public async addRouteAfterNavigation(latlngs: LatLngAltTime[], routingType: RoutingType | null, name: string | null) {
        if (latlngs.length < 2) {
            this.toastService.warning(this.resources.unableToLoadFromUrl);
            return;
        }
        const segmentsRoutingType = routingType ?? this.store.selectSnapshot((s: ApplicationState) => s.routeEditingState).routingType;
        const routedLatlngs = await Promise.all(latlngs.slice(1).map((latlng, index) =>
            this.routingProvider.getRoute(latlngs[index], latlng, segmentsRoutingType)));
        const start = routedLatlngs[0][0];
        const route: RouteDataWithoutState = {
            name: name || this.resources.route,
            description: "",
            markers: [],
            segments: [
                { latlngs: [start, start], routePoint: start, routingType: segmentsRoutingType },
                ...routedLatlngs.map(segmentLatlngs => ({
                    latlngs: segmentLatlngs,
                    routePoint: segmentLatlngs[segmentLatlngs.length - 1],
                    routingType: segmentsRoutingType
                }))
            ]
        };
        this.selectedRouteService.addRoutes([route]);
        this.mapService.fitBounds(SpatialHelper.getBounds(routedLatlngs.flat()), 100);
    }
}
