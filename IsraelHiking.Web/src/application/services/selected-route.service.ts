import { EventEmitter, inject, computed, Service } from "@angular/core";
import { some } from "lodash-es";
import { Store } from "@ngxs/store";
import { v4 as uuidv4 } from "uuid";
import type { Immutable } from "immer";

import { RoutesFactory } from "./routes.factory";
import { ResourcesService } from "./resources.service";
import { SpatialHelper } from "./spatial.helper";
import { ToastService } from "./toast.service";
import { SidebarService } from "./sidebar.service";
import { GpxDataContainerConverterService } from "./gpx-data-container-converter.service";
import { ShareUrlsService } from "./share-urls.service";
import { GeoJsonParser } from "./geojson.parser";
import { ElevationProvider } from "./elevation.provider";
import { RoutingProvider } from "./routing.provider";
import { GeoJSONUtils } from "./geojson-utils";
import { MINIMAL_ANGLE, MINIMAL_DISTANCE } from "./route-statistics.service";
import { SetRouteEditModeAction, SetSelectedRouteAction } from "../reducers/route-editing.reducer";
import { ToggleAddRecordingPoiAction } from "../reducers/recorded-route.reducer";
import {
    AddRouteAction,
    SplitRouteAction,
    ReplaceRouteAction,
    MergeRoutesAction,
    UpdateSegmentsAction,
    DeleteSegmentAction,
    AddPrivatePoiAction,
    ChangeRouteVisibilityAction
} from "../reducers/routes.reducer";
import { editableCopy } from "../reducers/editable-copy";
import type {
    RouteData,
    ApplicationState,
    RouteSegmentData,
    LatLngAltTime,
    RouteEditModeType,
    MarkerData,
    RouteDataWithoutState
} from "../models";

export type RouteViewProperties = {
    color: string;
    iconColor: string;
    iconSize: number;
    weight: number;
    opacity: number;
    name?: string;
    id?: string;
};

export const SEGMENT = "_segment_";
export const SEGMENT_POINT = "_segmentpoint_";
export const START_COLOR = "#43a047";
export const END_COLOR = "red";

@Service()
export class SelectedRouteService {
    private static readonly MERGE_THRESHOLD = 50; // meter.
    /** Above this number of points fetching the elevation data takes long enough to tell the user about it */
    private static readonly POINTS_FOR_CONVERSION_TOAST = 1000;

    private routes: Immutable<RouteData[]> = [];
    private selectedRouteId: string;

    public readonly selectedRouteHover = new EventEmitter<LatLngAltTime>();

    private readonly resources = inject(ResourcesService);
    private readonly routesFactory = inject(RoutesFactory);
    private readonly routingProvider = inject(RoutingProvider);
    private readonly toastService = inject(ToastService);
    private readonly sidebarService = inject(SidebarService);
    private readonly store = inject(Store);

    // Signal-backed so callers binding to editMode() and isEditingRoute() react under OnPush.
    private readonly presentRoutesSignal = this.store.selectSignal((state: ApplicationState) => state.routes.present);
    private readonly routeEditingStateSignal = this.store.selectSignal((state: ApplicationState) => state.routeEditingState);

    /** The edit mode of the selected route, "None" when there is no such route, whatever the store has. */
    public readonly editMode = computed<RouteEditModeType>(() => {
        const { selectedRouteId, editMode } = this.routeEditingStateSignal();
        return this.presentRoutesSignal().some(r => r.id === selectedRouteId) ? editMode : "None";
    });

    public readonly isEditingRoute = computed(() => this.editMode() !== "None");
    private readonly shareUrlsService = inject(ShareUrlsService);
    private readonly geoJsonParser = inject(GeoJsonParser);
    private readonly elevationProvider = inject(ElevationProvider);

    constructor() {
        this.store.select((state: ApplicationState) => state.routes.present).subscribe((r) => {
            this.routes = r;
        });
        this.store.select((state: ApplicationState) => state.routeEditingState.selectedRouteId).subscribe((id) => {
            this.selectedRouteId = id;
        });
    }

    public initialize() {
        if (this.routes.length > 10) {
            this.toastService.confirm({
                message: this.resources.tooManyRoutes,
                type: "Custom",
                customConfirmText: this.resources.ok,
                customDeclineText: this.resources.openRoutesPanel,
                confirmAction: () => { },
                declineAction: () => {
                    this.sidebarService.show("private-routes");
                }
            });
        }
    }

    public getSelectedRoute(): Immutable<RouteData> {
        return this.getRouteById(this.selectedRouteId);
    }

    /**
     * Undo and redo can remove or hide the selected route, in which case another route is selected instead.
     * The edit mode is kept even when there is no route to select, so that it is possible to continue undoing.
     */
    public syncSelectedRouteWithHistory() {
        const selectedRoute = this.getSelectedRoute();
        if (selectedRoute != null && selectedRoute.visible) {
            return;
        }
        const visibleRoute = this.routes.find(r => r.visible);
        const editMode = this.store.selectSnapshot((s: ApplicationState) => s.routeEditingState).editMode;
        this.store.dispatch(new SetSelectedRouteAction(visibleRoute?.id ?? null, editMode));
    }

    public areRoutesEmpty(): boolean {
        return this.routes.length === 0;
    }

    public getRouteById(id: string): Immutable<RouteData> {
        return this.routes.find((r) => r.id === id);
    }

    public getOrCreateSelectedRoute(): Immutable<RouteData> {
        if (this.selectedRouteId === null && this.routes.length > 0) {
            this.store.dispatch(new SetSelectedRouteAction(this.routes[0].id));
            if (!this.routes[0].visible) {
                this.store.dispatch(new ChangeRouteVisibilityAction(this.routes[0].id, true));
            }
        }
        if (this.routes.length === 0) {
            const data = this.routesFactory.createRouteData(this.createRouteName(), this.getLeastUsedColor());
            this.store.dispatch(new AddRouteAction(data));
            this.setSelectedRoute(data.id);
        }
        return this.getSelectedRoute();
    }

    public setSelectedRoute(routeId: string, editMode: RouteEditModeType = "None") {
        this.store.dispatch(new SetSelectedRouteAction(routeId, editMode));
    }

    public changeEditMode(editMode: RouteEditModeType) {
        if (this.store.selectSnapshot((s: ApplicationState) => s.recordedRouteState).isAddingPoi) {
            this.store.dispatch(new ToggleAddRecordingPoiAction());
        }
        this.store.dispatch(new SetRouteEditModeAction(editMode));
    }

    public createRouteName(routeName: string = this.resources.route): string {
        let availableRouteName = routeName;
        if (routeName.match(/\d+$/)) {
            // remove trailing numbers
            routeName = routeName.replace(/(.*) \d+/, "$1");
        }
        let index = 0;
        while (some(this.routes, (route) => route.name === availableRouteName)) {
            index++;
            availableRouteName = `${routeName} ${index}`;
        }
        return availableRouteName;
    }

    /**
     * @param colorToAvoid a color that must not be returned even when it is the least used one,
     * used when the new route needs to be told apart from the route it was created from.
     */
    public getLeastUsedColor(colorToAvoid?: string) {
        let colorCount = Infinity;
        let selectedColor = this.routesFactory.colors[0];
        for (const color of this.routesFactory.colors) {
            if (color === colorToAvoid) {
                continue;
            }
            const currentColorCount = this.routes.filter(r => r.color === color).length;
            if (currentColorCount < colorCount) {
                selectedColor = color;
                colorCount = currentColorCount;
            }
        }
        return selectedColor;
    }

    public isNameAvailable(name: string) {
        const route = this.routes.find((routeToFind) => routeToFind.name === name);
        return route == null && name != null && name !== "";
    }

    /**
     * This method is used to find the closest route in order to merge between routes.
     *
     * @param checkAgainstHead use to signal the method if to check against the beginning or the end of the selected route.
     */
    public getClosestRouteToSelected(checkAgainstHead: boolean): Immutable<RouteData> {
        const latLngToCheck = checkAgainstHead
            ? this.getSelectedRoute().segments[0].latlngs[0]
            : this.getLastLatLng(this.getSelectedRoute());
        let closetRoute = null;
        let minimalDistance = Infinity;
        for (const routeData of this.routes) {
            if (routeData.id === this.selectedRouteId || routeData.segments.length <= 0 || !routeData.visible) {
                continue;
            }
            const firstLatLng = routeData.segments[0].latlngs[0];
            const distanceToEnd = SpatialHelper.getDistanceInMeters(this.getLastLatLng(routeData), latLngToCheck);
            const distanceToStart = SpatialHelper.getDistanceInMeters(firstLatLng, latLngToCheck);
            const distance = Math.min(distanceToEnd, distanceToStart);
            if (distance < SelectedRouteService.MERGE_THRESHOLD && distance < minimalDistance) {
                closetRoute = routeData;
                minimalDistance = distance;
            }
        }
        return closetRoute;
    }

    /**
     * This will find the closest route to the GPS position,
     * It will start with trying to find the closest route with the best direction
     * and fall back to only distance if no route was found
     * @param currentLocation - the currecnt GPS location
     * @param heading - the current GPS heading, null when standing still
     * @returns the closest route
     */
    public getClosestRouteToGPS(currentLocation: LatLngAltTime, heading: number): Immutable<RouteData> {
        if (currentLocation == null) {
            return null;
        }
        let routeToReturn = this.getClosestRouteToGPSInternal(currentLocation, heading);
        if (routeToReturn == null && heading != null) {
            // In case there is no closest route, ignore heading and fallback to just distance based.
            routeToReturn = this.getClosestRouteToGPSInternal(currentLocation, null);
        }
        return routeToReturn
    }

    private getClosestRouteToGPSInternal(currentLocation: LatLngAltTime, heading: number): Immutable<RouteData> {
        let routeToReturn = null;
        let minimalWeight = MINIMAL_DISTANCE;
        if (heading !== null) {
            minimalWeight += MINIMAL_ANGLE;
        }
        for (const routeData of this.routes) {
            if (routeData.segments.length <= 0 || !routeData.visible) {
                continue;
            }
            let previousLatLng = routeData.segments[0].latlngs[0];
            for (const segment of routeData.segments) {
                if (segment.latlngs.length === 0) {
                    continue;
                }
                const segmentBounds = SpatialHelper.getBoundsForLatlngs(segment.latlngs);
                if (SpatialHelper.getDistanceFromPointToBounds(currentLocation, segmentBounds) >= minimalWeight) {
                    // No point in this segment can beat the best match so far, skip measuring them.
                    previousLatLng = segment.latlngs[segment.latlngs.length - 1];
                    continue;
                }
                for (const latLng of segment.latlngs) {
                    if (latLng === previousLatLng) {
                        continue;
                    }
                    let currentWeight = SpatialHelper.getDistanceFromPointToLine(currentLocation, [previousLatLng, latLng]);
                    if (heading != null) {
                        currentWeight += Math.abs(heading - SpatialHelper.getLineBearingInDegrees(previousLatLng, latLng));
                    }
                    if (currentWeight < minimalWeight) {
                        minimalWeight = currentWeight;
                        routeToReturn = routeData;
                    }
                    previousLatLng = latLng;
                }
            }
        }
        return routeToReturn;
    }

    private getLastSegment(routeData: Immutable<RouteData>): Immutable<RouteSegmentData> {
        return routeData.segments[routeData.segments.length - 1];
    }

    private getLastLatLng(routeData: Immutable<RouteData>): LatLngAltTime {
        const lastSegmentLatLngs = this.getLastSegment(routeData).latlngs;
        return lastSegmentLatLngs[lastSegmentLatLngs.length - 1];
    }

    public splitRoute(segmentIndex: number) {
        const selectedRoute = this.getSelectedRoute();
        const segments = [...selectedRoute.segments];
        const postfixSegments = segments.splice(segmentIndex + 1) as RouteSegmentData[];
        const startPoint = postfixSegments[0].latlngs[0];
        postfixSegments.splice(0, 0,
            {
                latlngs: [startPoint, startPoint],
                routePoint: startPoint,
                routingType: postfixSegments[0].routingType
            } as RouteSegmentData);
        const newRouteName = selectedRoute.name.indexOf(this.resources.split) === -1
            ? selectedRoute.name + " " + this.resources.split
            : selectedRoute.name;
        const splitRouteData =
            this.routesFactory.createRouteData(
                this.createRouteName(newRouteName),
                this.getLeastUsedColor());
        splitRouteData.segments = postfixSegments;
        const routeData = {
            ...selectedRoute,
            segments
        } as RouteData;
        this.store.dispatch(new SplitRouteAction(selectedRoute.id, routeData, splitRouteData));
    }

    public mergeRoutes(isSelectedRouteSecond: boolean) {
        let closestRoute = this.getClosestRouteToSelected(isSelectedRouteSecond);
        const selectedRoute = this.getSelectedRoute();
        const mergedRoute = {
            ...selectedRoute,
            markers: [...selectedRoute.markers, ...closestRoute.markers]
        } as RouteData;
        const latLngToCheck = isSelectedRouteSecond
            ? selectedRoute.segments[0].latlngs[0]
            : this.getLastLatLng(selectedRoute);
        const closestRouteLatLngToCheck = isSelectedRouteSecond
            ? closestRoute.segments[0].latlngs[0]
            : this.getLastLatLng(closestRoute);

        if (SpatialHelper.getDistanceInMeters(closestRouteLatLngToCheck, latLngToCheck) < SelectedRouteService.MERGE_THRESHOLD) {
            closestRoute = this.reverseRouteInternal(closestRoute);
        }
        const firstPart = editableCopy(isSelectedRouteSecond ? closestRoute.segments : selectedRoute.segments);
        const secondPart = editableCopy(isSelectedRouteSecond ? selectedRoute.segments : closestRoute.segments);

        // remove first segment (which is a signle point):
        secondPart.splice(0, 1);
        const lastSegmentLatlngs = firstPart[firstPart.length - 1].latlngs;
        const lastLatlngOfFirstPart = lastSegmentLatlngs[lastSegmentLatlngs.length - 1];
        if (lastLatlngOfFirstPart.lat !== secondPart[0].latlngs[0].lat &&
            lastLatlngOfFirstPart.lng !== secondPart[0].latlngs[0].lng) {
            secondPart[0].latlngs.splice(0, 0, lastLatlngOfFirstPart);
        }
        mergedRoute.segments = firstPart.concat(secondPart);
        this.store.dispatch(new MergeRoutesAction(selectedRoute.id, closestRoute.id, mergedRoute));
    }

    private reverseRouteInternal(route: Immutable<RouteData>): RouteData {
        let segments = [];
        if (route.segments.length === 0) {
            return editableCopy(route);
        }
        for (let segmentIndex = 0; segmentIndex < route.segments.length - 1; segmentIndex++) {
            const currentSegment = { ...route.segments[segmentIndex] };
            const nextSegment = { ...route.segments[segmentIndex + 1] };
            currentSegment.latlngs = [...nextSegment.latlngs].reverse();
            currentSegment.routingType = nextSegment.routingType;
            segments.push(currentSegment);
        }
        const lastSegment = { ...route.segments[route.segments.length - 1] };
        const lastPoint = lastSegment.latlngs[lastSegment.latlngs.length - 1];
        lastSegment.latlngs = [lastPoint, lastPoint];
        segments.push(lastSegment);
        segments = segments.reverse();
        return {
            ...route,
            segments
        } as RouteData;
    }

    public reverseRoute(routeId?: string) {
        const route = routeId ? this.getRouteById(routeId) : this.getSelectedRoute();
        const revered = this.reverseRouteInternal(route);
        this.store.dispatch(new ReplaceRouteAction(revered.id, revered));
    }

    public async removeSegment(segmentIndex: number) {
        const selectedRoute = this.getSelectedRoute();
        if (selectedRoute.segments.length - 1 === segmentIndex) {
            this.store.dispatch(new DeleteSegmentAction(selectedRoute.id, selectedRoute.segments.length - 1));
        } else {
            let latlngs = [
                selectedRoute.segments[segmentIndex + 1].routePoint,
                selectedRoute.segments[segmentIndex + 1].routePoint
            ];
            if (segmentIndex !== 0) {
                const startLatLng = selectedRoute.segments[segmentIndex].latlngs[0];
                const endLatLng = selectedRoute.segments[segmentIndex + 1].routePoint;
                latlngs = await this.routingProvider.getRoute(startLatLng, endLatLng, selectedRoute.segments[segmentIndex + 1].routingType);
            }
            const updatedSegment = {
                ...selectedRoute.segments[segmentIndex + 1],
                latlngs
            } as RouteSegmentData;
            this.store.dispatch(new UpdateSegmentsAction(selectedRoute.id, [segmentIndex, segmentIndex + 1], [updatedSegment]));
        }
    }

    public addRoutes(routes: RouteDataWithoutState[]) {
        if (routes.length === 0) {
            return;
        }
        if (routes.length === 1 && routes[0].segments.length === 0 && this.routes.length > 0) {
            // this is the case when the layer has markers only
            for (const marker of routes[0].markers) {
                const markerWithId = marker as MarkerData;
                if (!markerWithId.id) {
                    markerWithId.id = uuidv4();
                }
                this.store.dispatch(new AddPrivatePoiAction(this.selectedRouteId || this.routes[0].id, markerWithId));
            }
            if (this.selectedRouteId == null) {
                this.store.dispatch(new SetSelectedRouteAction(this.routes[0].id));
            }
            return;
        }
        for (const routeData of routes) {
            if (this.isNameAvailable(routeData.name) === false) {
                routeData.name = this.createRouteName(routeData.name);
            }
            const routeToAdd = this.routesFactory.createRouteDataAddMissingFields(routeData, this.getLeastUsedColor());
            this.store.dispatch(new AddRouteAction(routeToAdd));
            if (routes.indexOf(routeData) === 0) {
                this.setSelectedRoute(routeToAdd.id);
            }
        }
    }

    public raiseHoverSelectedRoute(latLng: LatLngAltTime) {
        this.selectedRouteHover.emit(latLng);
    }

    public getLatlngs(route: Immutable<RouteDataWithoutState>): LatLngAltTime[] {
        return route ? route.segments.map(s => s.latlngs).flat() : null;
    }

    public createSegmentId(route: Immutable<RouteData>, index: number) {
        return route.id + SEGMENT + index;
    }

    public createSegmentPointId(route: Immutable<RouteData>, index: number) {
        return route.id + SEGMENT_POINT + index;
    }

    public createFeaturesForEditingRoute(route: Immutable<RouteData>): GeoJSON.Feature<GeoJSON.LineString | GeoJSON.Point>[] {
        const features = [] as GeoJSON.Feature<GeoJSON.LineString | GeoJSON.Point>[];
        const routeProperties = this.routeToProperties(route);
        for (let segmentIndex = 0; segmentIndex < route.segments.length; segmentIndex++) {
            const segmentFeature = {
                type: "Feature",
                id: this.createSegmentId(route, segmentIndex),
                properties: {
                    ...routeProperties,
                    id: this.createSegmentId(route, segmentIndex)
                },
                geometry: {
                    type: "LineString",
                    coordinates: route.segments[segmentIndex].latlngs.map(l => SpatialHelper.toCoordinate(l))
                }
            } as GeoJSON.Feature<GeoJSON.LineString>;
            features.push(segmentFeature);
            const segmentPointFeature = {
                type: "Feature",
                id: this.createSegmentPointId(route, segmentIndex),
                properties: {
                    ...routeProperties,
                    id: this.createSegmentPointId(route, segmentIndex)
                },
                geometry: {
                    type: "Point",
                    coordinates: SpatialHelper.toCoordinate(route.segments[segmentIndex].routePoint)
                }
            } as GeoJSON.Feature<GeoJSON.Point>;
            if (segmentIndex === 0) {
                segmentPointFeature.properties.color = START_COLOR;
            } else if (segmentIndex === route.segments.length - 1) {
                segmentPointFeature.properties.color = END_COLOR;
            }
            features.push(segmentPointFeature);
        }
        return features;
    }

    public createFeaturesForRoute(
        route: Immutable<RouteDataWithoutState>): GeoJSON.Feature<GeoJSON.LineString | GeoJSON.Point>[] {
        const features = [] as GeoJSON.Feature<GeoJSON.LineString | GeoJSON.Point>[];
        const routeCoordinates = route.segments.map(s => s.latlngs).flat().map(l => SpatialHelper.toCoordinate(l));
        const routeProperties = this.routeToProperties(route);
        for (const marker of route.markers) {
            const markerFeature = {
                type: "Feature",
                properties: {
                    color: "transparent",
                    strokeColor: routeProperties.color
                },
                geometry: {
                    type: "Point",
                    coordinates: SpatialHelper.toCoordinate(marker.latlng)
                }
            } as GeoJSON.Feature<GeoJSON.Point>;
            features.push(markerFeature);
        }
        if (routeCoordinates.length < 2) {
            return features;
        }
        features.push({
            type: "Feature",
            id: routeProperties.id,
            properties: routeProperties,
            geometry: {
                type: "LineString",
                coordinates: routeCoordinates
            }
        });
        features.push({
            type: "Feature",
            id: routeProperties.id + "_start",
            properties: {
                ...routeProperties,
                color: START_COLOR,
                strokeColor: "white",
                id: routeProperties.id + "_start"
            },
            geometry: {
                type: "Point",
                coordinates: routeCoordinates[0]
            }
        });
        features.push({
            type: "Feature",
            id: routeProperties.id + "_end",
            properties: {
                ...routeProperties,
                color: END_COLOR,
                strokeColor: "white",
                id: routeProperties.id + "_end"
            },
            geometry: {
                type: "Point",
                coordinates: routeCoordinates[routeCoordinates.length - 1]
            }
        });
        return features;
    }

    private routeToProperties(route: Immutable<RouteDataWithoutState>): RouteViewProperties {
        const color = route.color;
        const opacity = route.opacity == null ? 1.0 : route.opacity;
        const width = route.weight;
        const iconColor = opacity > 0.5 ? this.routesFactory.invertColorToBW(color) : color;
        const iconSize = width < 10 ? 0.5 : 0.5 * width / 10.0;
        return {
            color,
            iconColor,
            iconSize,
            weight: width,
            opacity,
            name: route.name,
            id: route.id
        };
    }

    public hasHiddenRoutes(): boolean {
        return this.routes.some(r => !r.visible);
    }

    public async convertToRoute(fullFeature: Immutable<GeoJSON.Feature>, description: string) {
        if (fullFeature.properties.poiSource === "Users") {
            const shareUrl = await this.shareUrlsService.getShareUrl(fullFeature.properties.identifier);
            for (const route of shareUrl.dataContainer.routes) {
                const newRoute = this.routesFactory.createRouteDataAddMissingFields(route, this.getLeastUsedColor());
                this.store.dispatch(new AddRouteAction(newRoute));
                this.setSelectedRoute(newRoute.id);
            }
            return;
        }
        const routes = this.geoJsonParser.toRoutes(fullFeature as GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>);
        const featureColor = GeoJSONUtils.getFeatureColor(fullFeature);
        const pointsCount = routes.reduce((count, route) => count + route.latlngs.length, 0);
        if (pointsCount > SelectedRouteService.POINTS_FOR_CONVERSION_TOAST) {
            this.toastService.info(this.resources.convertingToRoutePleaseWait);
        }
        for (let i = 0; i < routes.length; i++) {
            const route = routes[i];
            const name = this.createRouteName(route.name);
            const newRoute = this.routesFactory.createRouteData(name, this.getLeastUsedColor());
            if (i === 0 && featureColor) {
                newRoute.color = featureColor;
            }
            await this.elevationProvider.updateHeights(route.latlngs);
            newRoute.description = description;
            newRoute.segments = GpxDataContainerConverterService.getSegmentsFromLatlngs(route.latlngs, "Hike");
            this.store.dispatch(new AddRouteAction(newRoute));
            this.setSelectedRoute(newRoute.id);
        }
    }
}
