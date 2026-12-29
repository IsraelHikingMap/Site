import { inject, Service } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { cloneDeep } from "lodash-es";
import { firstValueFrom } from "rxjs";
import { filter, skip, timeout } from "rxjs/operators";
import { validate as validateUuid } from "uuid";
import { Store } from "@ngxs/store";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import type { Immutable } from "immer";
import type { FilterSpecification } from "maplibre-gl";

import { ResourcesService } from "./resources.service";
import { HashService, PoiRouteUrlInfo, RouteStrings } from "./hash.service";
import { WhatsAppService } from "./whatsapp.service";
import { DatabaseService } from "./database.service";
import { SpatialHelper } from "./spatial.helper";
import { LoggingService } from "./logging.service";
import { MapService } from "./map.service";
import { OverpassTurboService } from "./overpass-turbo.service";
import { GeoJSONUtils } from "./geojson-utils";
import { INatureService } from "./inature.service";
import { WikidataService } from "./wikidata.service";
import { ImageAttributionService } from "./image-attribution.service";
import { OsmTagsService, PoiProperties } from "./osm-tags.service";
import { ShareUrlsService } from "./share-urls.service";
import { AddToPoiQueueAction, RemoveFromPoiQueueAction } from "../reducers/offline.reducer";
import { SetUploadMarkerDataAction } from "../reducers/poi.reducer";
import { Urls } from "../urls";
import type {
    MarkerData,
    LatLngAltTime,
    ApplicationState,
    Category,
    IconColorLabel,
    NorthEast,
    EditablePublicPointData,
    UpdateablePublicPoiData,
    ShareUrl,
    PublicRoutesFilter
} from "../models";

export type SimplePointType = "Tap" | "CattleGrid" | "Parking" | "OpenGate" | "ClosedGate" | "Block" | "PicnicSite" | "Bench"

export type PoiSocialLinks = {
    poiLink: string;
    facebook: string;
    whatsapp: string;
    waze: string;
    googleMaps: string;
};

export type SelectableCategory = Category & {
    selectedIcon: IconColorLabel;
}

@Service()
export class PoiService {
    /** The zooms the points tiles are made for - the map shows no points below the first and overzooms past the last */
    /** The lowest zoom the points tiles are made for, below which the map shows no points at all */
    public static readonly POINTS_TILES_MIN_ZOOM = 10;
    private static readonly POINTS_TILES_MAX_ZOOM = 14;
    private static readonly POINTS_TILES_LAYERS = ["global_points", "external"];

    private poisCache: GeoJSON.Feature[] = [];
    private queueIsProcessing = false;

    private readonly resources = inject(ResourcesService);
    private readonly httpClient = inject(HttpClient);
    private readonly whatsappService = inject(WhatsAppService);
    private readonly hashService = inject(HashService);
    private readonly databaseService = inject(DatabaseService);
    private readonly loggingService = inject(LoggingService);
    private readonly mapService = inject(MapService);
    private readonly iNatureService = inject(INatureService);
    private readonly wikidataService = inject(WikidataService);
    private readonly overpassTurboService = inject(OverpassTurboService);
    private readonly imageAttributinoService = inject(ImageAttributionService);
    private readonly shareUrlsService = inject(ShareUrlsService);
    private readonly store = inject(Store);

    /**
     * The queue is also handled after a login, since the features that were not uploaded without one are kept for it.
     */
    public initialize() {
        this.store.select((state: ApplicationState) => state.offlineState.uploadPoiQueue).subscribe((items: Immutable<string[]>) => this.handleUploadQueueChanges(items));
        this.store.select((state: ApplicationState) => state.userState.userInfo).pipe(skip(1), filter(userInfo => userInfo != null)).subscribe(() => {
            this.handleUploadQueueChanges(this.store.selectSnapshot((state: ApplicationState) => state.offlineState.uploadPoiQueue));
        });
    }

    private async handleUploadQueueChanges(items: Immutable<string[]>) {
        if (items.length === 0) {
            this.loggingService.info("[POIs] Upload queue changed and now it is empty");
            return;
        }
        if (this.queueIsProcessing) {
            this.loggingService.info("[POIs] Upload queue is currently processing, ignoring changes");
            return;
        }
        this.queueIsProcessing = true;
        const firstItemId = items[0];
        this.loggingService.info(`[POIs] Upload queue changed, items in queue: ${items.length}, first item id: ${firstItemId}`);

        const feature = await this.databaseService.getPoiFromUploadQueue(firstItemId);
        if (feature == null) {
            this.loggingService.info(`[POIs] Upload queue has element which is not in the database, removing item: ${firstItemId}`);
            this.queueIsProcessing = false;
            this.store.dispatch(new RemoveFromPoiQueueAction(firstItemId));
            return;
        }
        try {
            const postAddress = Urls.poi + "?language=" + this.resources.getCurrentLanguageCodeSimplified();
            const putAddress = Urls.poi + this.getFeatureId(feature) + "?language=" + this.resources.getCurrentLanguageCodeSimplified();
            const poi$ = validateUuid(this.getFeatureId(feature))
                ? this.httpClient.post<GeoJSON.Feature>(postAddress, feature).pipe(timeout(180000))
                : this.httpClient.put<GeoJSON.Feature>(putAddress, feature).pipe(timeout(180000));
            const poi = await firstValueFrom(poi$);
            if (feature.properties.poiIsSimple) {
                this.loggingService.info("[POIs] Uploaded successfully a simple feature with generated id: " +
                    `${firstItemId} at: ${JSON.stringify(GeoJSONUtils.getLocation(feature))}, removing from upload queue`);
            } else {
                this.loggingService.info("[POIs] Uploaded successfully a feature with id:" +
                    `${this.getFeatureId(poi) ?? firstItemId}, removing from upload queue`);
            }
            this.databaseService.removePoiFromUploadQueue(firstItemId);
            this.queueIsProcessing = false;
            this.store.dispatch(new RemoveFromPoiQueueAction(firstItemId));
        } catch (ex) {
            this.queueIsProcessing = false;
            const typeAndMessage = this.loggingService.getErrorTypeAndMessage(ex);
            if (typeAndMessage.statusCode === 401) {
                this.loggingService.error(`[POIs] Failed to upload feature with id: ${firstItemId}, keeping it in the queue ` +
                    `until the next login: ${typeAndMessage.message}`);
                return;
            }
            switch (typeAndMessage.type) {
                case "timeout":
                    this.loggingService.error(`[POIs] Failed to upload feature with id: ${firstItemId}, but will try later due to ` +
                        `client side timeout error: ${typeAndMessage.message}`);
                    break;
                case "client":
                    this.loggingService.error(`[POIs] Failed to upload feature with id: ${firstItemId}, but will try later due to ` +
                        `client side general error: ${typeAndMessage.message}`);
                    break;
                default:
                    this.loggingService.error(`[POIs] Failed to upload feature with id: ${firstItemId}, removing from queue due to ` +
                        `server side error: ${typeAndMessage.message}`);
                    // No timeout and not a client side error - i.e. error from server - need to remove this feature from queue
                    this.store.dispatch(new RemoveFromPoiQueueAction(firstItemId));
            }
        }
    }

    private getGeolocation(feature: GeoJSON.Feature): LatLngAltTime {
        switch (feature.geometry.type) {
            case "Point":
                return SpatialHelper.toLatLng(feature.geometry.coordinates);
            case "LineString":
                return SpatialHelper.toLatLng(feature.geometry.coordinates[0]);
            case "Polygon": {
                const bounds = SpatialHelper.getBoundsForFeature(feature);
                return {
                    lat: (bounds.northEast.lat + bounds.southWest.lat) / 2,
                    lng: (bounds.northEast.lng + bounds.southWest.lng) / 2
                };
            }
            case "MultiPolygon": {
                const bounds = SpatialHelper.getBoundsForFeature(feature);
                return {
                    lat: (bounds.northEast.lat + bounds.southWest.lat) / 2,
                    lng: (bounds.northEast.lng + bounds.southWest.lng) / 2
                };
            }
            case "MultiLineString":
                return SpatialHelper.toLatLng(feature.geometry.coordinates[0][0]);
            default:
                throw new Error("Unsupported geometry type: " + feature.geometry.type);
        }
    }

    /**
     * This will adjust the locaiton accorting to the location in the tile 
     * instead of clalculating a different location based on the geometry.
     * This is somewhat of a hack to solve a difference of calculation between 
     * the tile generation and client side calculation.
     * @param id - the id of the poi, for example OSM_way_1234
     * @param poi - the point of interest to adjust
     */
    private adjustGeolocationBasedOnTileData(id: string, poi: GeoJSON.Feature<GeoJSON.Geometry, PoiProperties>) {
        if (poi.geometry.type === "Point") {
            return;
        }
        const feature = this.mapService.getFeaturesFromTiles([this.resources.globalPointsExternalLayer, this.resources.globalPointsLayer])
            .find(f => this.osmTileFeatureToPoiIdentifier(f) === id);
        if (feature != null) {
            poi.properties.poiGeolocation = this.getGeolocation(feature);
        }
    }

    /**
     * Gets the POIs the map holds for the part of the world it currently shows. A map that is not
     * displayed renders nothing, so a caller that outlives the map on screen needs to keep the result.
     * @param layers the layers to read, the points layers or a lines layer whose POIs are then placed on their
     * line where the map shows it
     * @param filter limits the points to those the map itself matches, see {@link MapService.getFeaturesFromTiles}
     */
    public getPoisFromTiles(layers: string[], filter?: FilterSpecification): GeoJSON.Feature<GeoJSON.Point, PoiProperties>[] {
        return this.convertFeaturesToPoints(this.mapService.getFeaturesFromTiles(layers, filter));
    }

    /**
     * Gets the POIs with an image in the four points tiles closest to a location, at the zoom the map reads them for
     * the given zoom. The tiles are read rather than the map, which holds a tile zoomed in past its own zoom cut down to
     * what is on screen.
     */
    public async getPoisWithImageAround(latlng: LatLngAltTime, zoom: number): Promise<GeoJSON.Feature<GeoJSON.Point, PoiProperties>[]> {
        if (zoom < PoiService.POINTS_TILES_MIN_ZOOM) {
            return [];
        }
        const tileZoom = Math.min(Math.floor(zoom), PoiService.POINTS_TILES_MAX_ZOOM);
        const tile = SpatialHelper.toTile(latlng, tileZoom);
        const left = Math.round(tile.x) - 1;
        const top = Math.round(tile.y) - 1;
        const tiles = [[left, top], [left + 1, top], [left, top + 1], [left + 1, top + 1]];
        const features = await Promise.all(tiles.map(([x, y]) => this.getFeaturesWithImageFromTile(x, y, tileZoom)));
        return this.convertFeaturesToPoints(features.flat());
    }

    /** A tile that can not be read, such as one the server does not have, has no features */
    private async getFeaturesWithImageFromTile(x: number, y: number, z: number): Promise<GeoJSON.Feature[]> {
        const url = Urls.globalPointsTiles.replace("{z}", z.toString()).replace("{x}", x.toString()).replace("{y}", y.toString());
        try {
            const { data } = await this.databaseService.getSliceTile(url);
            const tile = new VectorTile(new PbfReader(new Uint8Array(data)));
            return PoiService.POINTS_TILES_LAYERS
                .map(name => tile.layers[name])
                .filter(layer => layer != null)
                .flatMap(layer => Array.from({ length: layer.length }, (_, index) => layer.feature(index)))
                .filter(feature => feature.properties.image)
                .map(feature => feature.toGeoJSON(x, y, z));
        } catch {
            return [];
        }
    }

    /** Places every POI on a point, keeping each one once although more than one tile can hold it */
    private convertFeaturesToPoints(features: GeoJSON.Feature[]): GeoJSON.Feature<GeoJSON.Point, PoiProperties>[] {
        const hashSet = new Set();
        let pois = features.map(feature => {
            const poi = this.convertFeatureToPoi(feature, this.osmTileFeatureToPoiIdentifier(feature));
            // convert to point for clustering
            const pointFeature: GeoJSON.Feature<GeoJSON.Point, PoiProperties> = {
                type: "Feature",
                properties: { ...poi.properties },
                geometry: {
                    type: "Point",
                    coordinates: [poi.properties.poiGeolocation.lng, poi.properties.poiGeolocation.lat]
                }
            };
            return pointFeature;
        });
        pois = pois.filter(p => {
            if (hashSet.has(p.properties.poiId)) {
                return false;
            }
            hashSet.add(p.properties.poiId);
            return true;
        });
        return pois;
    }

    public osmTileFeatureToPoiIdentifier(feature: GeoJSON.Feature): string {
        if (feature.properties.identifier) {
            return feature.properties.identifier;
        }
        const osmType = feature.id.toString().endsWith("1") ? "node_" : feature.id.toString().endsWith("2") ? "way_" : "relation_";
        return osmType + Math.floor((Number(feature.id) / 10));
    }

    private poiIdentifierToTypeAndId(id: string): { type: string, osmId: string } {
        const osmTypeAndId = id.split("_");
        return {
            type: osmTypeAndId[0],
            osmId: osmTypeAndId[1]
        };
    }

    private convertFeatureToPoi(feature: GeoJSON.Feature, id: string): GeoJSON.Feature<GeoJSON.Geometry, PoiProperties> {
        const poi: GeoJSON.Feature<GeoJSON.Geometry, PoiProperties> = {
            type: "Feature",
            geometry: feature.geometry,
            properties: JSON.parse(JSON.stringify(feature.properties)) || {}
        };
        poi.properties.identifier = poi.properties.identifier || id;
        poi.properties.poiSource = poi.properties.poiSource || "OSM";
        poi.properties.poiId = poi.properties.poiId || poi.properties.poiSource + "_" + poi.properties.identifier;
        poi.properties.poiGeolocation = poi.properties.poiGeolocation || this.getGeolocation(feature);
        OsmTagsService.setIconColorCategory(feature, poi);
        return poi;
    }

    private filterFeatures(features: GeoJSON.Feature<GeoJSON.Point, PoiProperties>[], categories: Immutable<string[]>): GeoJSON.Feature<GeoJSON.Point, PoiProperties>[] {
        const visibleFeatures = [];
        const language = this.resources.getCurrentLanguageCodeSimplified();
        for (const feature of features) {
            if (categories.indexOf(feature.properties.poiCategory) === -1) {
                continue;
            }
            if (GeoJSONUtils.getTitle(feature, language) || this.hasExtraData(feature, language)) {
                visibleFeatures.push(feature);
            }
        }
        return visibleFeatures;
    }

    public getPoisGeoJson(): GeoJSON.FeatureCollection<GeoJSON.Point, PoiProperties> {
        const categoires = this.store.selectSnapshot((s: ApplicationState) => s.layersState.visiblePoisCategories)
        if (categoires.length === 0) {
            return {
                type: "FeatureCollection",
                features: []
            };
        }
        const tileFeautes = this.getPoisFromTiles([this.resources.globalPointsExternalLayer, this.resources.globalPointsLayer]);
        return {
            type: "FeatureCollection",
            features: this.filterFeatures(tileFeautes, categoires)
        };
    }

    /**
     * @param filters the filters to apply
     * @param pois the POIs to filter, read from the map by {@link getPoisFromTiles}
     */
    public async getPublicRoutes(filters: Immutable<PublicRoutesFilter>,
        pois: GeoJSON.Feature<GeoJSON.Point, PoiProperties>[]): Promise<GeoJSON.FeatureCollection<GeoJSON.Point, PoiProperties>> {
        if (filters.categories.length === 0) {
            return {
                type: "FeatureCollection",
                features: []
            };
        }
        const { featureFilter } = await import("@maplibre/maplibre-gl-style-spec");
        const filter = featureFilter(this.getPublicRoutesFilterExpression(filters), "publicRoutes").filter;
        return {
            type: "FeatureCollection",
            features: this.filterFeatures(pois, filters.categories)
                .filter(feature => filter({ zoom: 0 }, { type: "Point", properties: feature.properties }))
        };
    }

    /**
     * The filter of the public routes, applied by the map to the lines it draws and by {@link getPublicRoutes}
     * to the routes the list shows, so both show the same routes.
     */
    public getPublicRoutesFilterExpression(filters: Immutable<PublicRoutesFilter>): FilterSpecification {
        const factor = this.getLengthFilterFactor();
        const length = ["get", "poiLength"];
        const conditions: unknown[] = [
            ["in", ["get", "poiCategory"], ["literal", filters.categories]],
            ["in", ["coalesce", ["get", "poiDifficulty"], "Unknown"], ["literal", filters.difficulty]],
            ["any", ["!", ["has", "poiLength"]], [">=", length, filters.lengthRange[0] * factor]]
        ];
        if (filters.lengthRange[1] < 50) {
            conditions.push(["any", ["!", ["has", "poiLength"]], ["<=", length, filters.lengthRange[1] * factor]]);
        }
        if (filters.userId) {
            conditions.push(["==", ["get", "poiUserId"], filters.userId]);
        }
        return ["all", ...conditions] as FilterSpecification;
    }

    /** How many meters a unit of the length filter is, a kilometer or a mile */
    private getLengthFilterFactor(): number {
        const units = this.store.selectSnapshot((s: ApplicationState) => s.configuration).units;
        return units === "metric" ? 1000.0 : 1609.344;
    }

    public async getBasicInfo(id: string, source: string, language?: string): Promise<GeoJSON.Feature> {
        const itemInCache = this.poisCache.find(f => this.getFeatureId(f) === id && f.properties.source === source);
        if (itemInCache) {
            return cloneDeep(itemInCache);
        }
        try {
            switch (source) {
                case "new": {
                    const uploadMarkerData = this.store.selectSnapshot((s: ApplicationState) => s.poiState).uploadMarkerData;
                    const newFeature: GeoJSON.Feature = {
                        id: "",
                        type: "Feature",
                        properties: {
                            poiSource: "OSM",
                            poiId: "",
                            identifier: ""
                        },
                        geometry: {
                            type: "Point",
                            coordinates: SpatialHelper.toCoordinate(uploadMarkerData.latlng)
                        }
                    };
                    return newFeature;
                }
                case "OSM": {
                    const { osmId, type } = this.poiIdentifierToTypeAndId(id);
                    const feature = await this.overpassTurboService.getFeature(type, osmId);
                    const poi = this.convertFeatureToPoi(feature, id);
                    this.adjustGeolocationBasedOnTileData(id, poi);
                    return poi;
                }
                case RouteStrings.COORDINATES: {
                    const poi = this.getFeatureFromCoordinatesId(id, language);
                    return poi;
                }
                case "Users": {
                    const shareUrl = await this.shareUrlsService.getShareUrl(id);
                    const poi = this.convertShareUrlToPoi(shareUrl);
                    this.poisCache.splice(0, 0, poi);
                    return poi;
                }
                default: {
                    throw new Error(`Unsupported POI source: ${source}`);
                }
            }
        } catch (ex) {
            const feature = this.mapService.getFeaturesFromTiles([this.resources.globalPointsExternalLayer, this.resources.globalPointsLayer]).find(f => this.osmTileFeatureToPoiIdentifier(f) === id);
            if (feature == null) {
                const message = `Failed to load POI ${id} from offline or in-memory tiles after failing to get it from server, error: ${(ex as Error).message}`;
                this.loggingService.warning(`[POIs] ${message}`);
                throw new Error(message, { cause: ex });
            }
            return this.convertFeatureToPoi(feature, id);
        }
    }

    private convertShareUrlToPoi(shareUrl: ShareUrl): GeoJSON.Feature {
        let geometry: GeoJSON.LineString | GeoJSON.MultiLineString;
        const geoLocation = shareUrl.start ? shareUrl.start : shareUrl.dataContainer.routes[0].segments[0].latlngs[0];
        if (shareUrl.dataContainer.routes.length > 1) {
            geometry = {
                type: "MultiLineString",
                coordinates: shareUrl.dataContainer.routes.map(r => r.segments.map(s => s.latlngs).flat().map(l => [l.lng, l.lat]))
            };
        } else {
            geometry = {
                type: "LineString",
                coordinates: shareUrl.dataContainer.routes[0].segments.map(s => s.latlngs).flat().map(l => [l.lng, l.lat])
            };
        }
        const poi: GeoJSON.Feature = {
            type: "Feature" as const,
            geometry,
            properties: {
                poiCategory: shareUrl.type,
                poiSource: "Users",
                poiIcon: shareUrl.type === "Hiking" ? "icon-hike" : shareUrl.type === "Biking" ? "icon-bike" : shareUrl.type === "4x4" ? "icon-four-by-four" : "icon-question",
                poiIconColor: "black",
                poiDifficulty: shareUrl.difficulty,
                poiGeolocation: geoLocation,
                poiId: "Users_" + shareUrl.id,
                poiUserId: shareUrl.osmUserId,
                identifier: shareUrl.id,
                name: shareUrl.title,
                description: shareUrl.description,
                image: this.shareUrlsService.getImageUrlFromShareId(shareUrl.id)
            }
        }
        if (shareUrl.website) {
            poi.properties.website = shareUrl.website;
        }
        return poi;
    }

    public async updateExtendedInfo(feature: GeoJSON.Feature, language?: string): Promise<GeoJSON.Feature> {
        const { osmId, type } = this.poiIdentifierToTypeAndId(feature.properties.identifier);
        let wikidataPromise = Promise.resolve();
        let inaturePromise = Promise.resolve();
        let placePromise = Promise.resolve(null as GeoJSON.Feature);
        let wayPromise = Promise.resolve(null as GeoJSON.Feature);
        if (feature.properties.wikidata) {
            wikidataPromise = this.wikidataService.enritchFeatureFromWikimedia(feature, language);
        }
        if (feature.properties["ref:IL:inature"]) {
            inaturePromise = this.iNatureService.enritchFeatureFromINature(feature);
        }
        if (feature.properties["ref:IL:jeepolog"]) {
            GeoJSONUtils.setPropertyUnique(feature, "website", Urls.jeepologThread + feature.properties["ref:IL:jeepolog"]);
        }
        if (type === "node" && feature.properties.place) {
            placePromise = this.overpassTurboService.getPlaceGeometry(osmId);
        }
        if (type === "way" && (feature.properties.highway || feature.properties.waterway)) {
            wayPromise = this.overpassTurboService.getLongWay(osmId,
                feature.properties["mtb:name"] || feature.properties.name,
                feature.properties.waterway != null,
                feature.properties["mtb:name"] != null);
        }
        try {
            await Promise.all([wikidataPromise, inaturePromise, placePromise, wayPromise]);
            const placeFeature = await placePromise;
            if (placeFeature != null) {
                feature.geometry = placeFeature.geometry;
            }
            const longWayFeature = await wayPromise;
            if (longWayFeature != null) {
                feature.geometry = longWayFeature.geometry;
            }
            this.poisCache.splice(0, 0, feature);
        } catch (ex) {
            this.loggingService.warning(`[POIs] Failed to enrich feature with id: ${feature.properties.poiId}, error: ${(ex as Error).message}`);
        }
        return feature;
    }

    public getLatLngFromId(id: string): LatLngAltTime {
        const split = id.split("_");
        return { lat: +split[0], lng: +split[1] };
    }

    public getFeatureFromCoordinatesId(id: string, language: string): GeoJSON.Feature {
        const latlng = this.getLatLngFromId(id);
        const feature = {
            type: "Feature",
            id: `${RouteStrings.COORDINATES}_${id}`,
            properties: {
                poiId: `${RouteStrings.COORDINATES}_${id}`,
                identifier: id,
                poiSource: RouteStrings.COORDINATES,
                poiIcon: "icon-globe",
                poiIconColor: "black"
            },
            geometry: {
                type: "Point",
                coordinates: SpatialHelper.toCoordinate(latlng)
            }
        } as GeoJSON.Feature;
        GeoJSONUtils.setLocation(feature, latlng);
        GeoJSONUtils.setTitle(feature, id, language);
        return feature;
    }

    private async addPointToUploadQueue(feature: GeoJSON.Feature): Promise<void> {
        this.poisCache = [];
        this.loggingService.info(`[POIs] adding POI with id ${this.getFeatureId(feature)} to queue`);
        await this.databaseService.addPoiToUploadQueue(feature);
        this.store.dispatch(new AddToPoiQueueAction(this.getFeatureId(feature)));
    }

    public getPoiSocialLinks(feature: Immutable<GeoJSON.Feature>): PoiSocialLinks {
        const language = this.resources.getCurrentLanguageCodeSimplified();
        const poiLink = this.hashService.getFullUrlFromPoiId({
            source: feature.properties.poiSource,
            id: feature.properties.identifier,
            language
        } as PoiRouteUrlInfo);
        const escaped = encodeURIComponent(poiLink);
        const location = GeoJSONUtils.getLocation(feature);
        return {
            poiLink,
            facebook: `${Urls.facebook}${escaped}`,
            whatsapp: this.whatsappService.getUrl(GeoJSONUtils.getTitle(feature, language), escaped) as string,
            waze: `${Urls.waze}${location.lat},${location.lng}`,
            googleMaps: `${Urls.googleMaps}${location.lat},${location.lng}`
        };
    }

    private mergeFeatureWithUploadMarker(feature: GeoJSON.Feature, markerData: Immutable<MarkerData>) {
        const language = this.resources.getCurrentLanguageCodeSimplified();
        if (validateUuid(markerData.id)) {
            feature.id = markerData.id;
            feature.properties.identifier = markerData.id;
        }
        GeoJSONUtils.setTitle(feature, feature.properties["name:" + language] || markerData.title, language);
        GeoJSONUtils.setDescription(feature, feature.properties["description:" + language] || markerData.description, language);
        GeoJSONUtils.setLocation(feature, markerData.latlng);
        feature.properties.poiIcon = feature.properties.poiIcon || `icon-${markerData.type || "star"}`;
        for (const url of (markerData.urls.filter(u => u.mimeType.startsWith("image")).map(u => u.url))) {
            GeoJSONUtils.setProperty(feature, "image", url);
        }
    }

    public getItmCoordinates(feature: GeoJSON.Feature): NorthEast {
        return {
            east: feature.properties.poiItmEast,
            north: feature.properties.poiItmNorth
        } as NorthEast;
    }

    public async getClosestPoint(location: LatLngAltTime, language: string): Promise<{ type: string, id: string, title: string } | null> {
        try {
            const features = await this.overpassTurboService.getPointsInArea(location);
            let closestFeature: GeoJSON.Feature<GeoJSON.Point, PoiProperties> | null = null;
            let closestDistance = Number.MAX_VALUE;
            for (const feature of features.features) {
                const poi: GeoJSON.Feature<GeoJSON.Point, PoiProperties> = {
                    type: "Feature",
                    geometry: feature.geometry,
                    properties: JSON.parse(JSON.stringify(feature.properties)) || {}
                };
                OsmTagsService.setIconColorCategory(feature, poi);
                if (poi.properties.poiIcon === "icon-search") {
                    continue;
                }
                poi.properties.poiId = (feature.id as string).replace("node/", "node_");
                const distance = SpatialHelper.getDistance(location, SpatialHelper.toLatLng(feature.geometry.coordinates));
                if (distance < closestDistance) {
                    closestFeature = poi;
                    closestDistance = distance;
                }
            }
            if (closestFeature !== null) {
                const title = GeoJSONUtils.getTitle(closestFeature, language);
                return { type: closestFeature.properties.poiIcon.replace("icon-", ""), id: closestFeature.properties.poiId, title };
            }
        } catch (ex) {
            this.loggingService.warning(`[POIs] Unable to get closest POI: ${(ex as Error).message}`);
        }
        return null;
    }

    public addSimplePoint(latlng: LatLngAltTime, pointType: SimplePointType, id: string): Promise<void> {
        const feature = {
            id,
            type: "Feature",
            properties: {
                poiIsSimple: true,
                poiType: pointType,
                poiId: id,
                poiSource: "OSM"
            },
            geometry: {
                type: "Point",
                coordinates: SpatialHelper.toCoordinate(latlng)
            }
        } as GeoJSON.Feature;
        GeoJSONUtils.setLocation(feature, latlng);
        return this.addPointToUploadQueue(feature);
    }

    public addComplexPoi(info: EditablePublicPointData): Promise<void> {
        const feature = this.getFeatureFromEditableData(info);
        GeoJSONUtils.setLocation(feature, info.location);
        const id = info.id;
        feature.id = id;
        feature.properties.poiId = id;
        feature.properties.poiSource = "OSM";
        feature.geometry = {
            type: "Point",
            coordinates: SpatialHelper.toCoordinate(info.location)
        };
        return this.addPointToUploadQueue(feature);
    }

    public async updateComplexPoi(info: EditablePublicPointData, updateLocation: boolean) {
        const originalFeature = info.originalFeature
        const editableDataBeforeChanges = await this.getUpdatableDataFromFeature(originalFeature);
        let hasChages = false;
        const originalId = this.getFeatureId(originalFeature);
        let featureContainingOnlyChanges = {
            id: originalId,
            type: "Feature",
            geometry: originalFeature.geometry,
            properties: {
                poiId: originalId,
                identifier: originalFeature.properties.identifier,
                poiSource: originalFeature.properties.poiSource
            }
        } as GeoJSON.Feature;

        if (this.store.selectSnapshot((state: ApplicationState) => state.offlineState.uploadPoiQueue).indexOf(originalId) !== -1) {
            // this is the case where there was a previous update request but this has not been uploaded to the server yet...
            const featureFromDatabase = await this.databaseService.getPoiFromUploadQueue(originalId);
            if (featureFromDatabase != null) {
                featureContainingOnlyChanges = featureFromDatabase;
                hasChages = true;
            }
        }

        if (updateLocation) {
            GeoJSONUtils.setLocation(featureContainingOnlyChanges, info.location);
            hasChages = true;
        }
        const language = this.resources.getCurrentLanguageCodeSimplified();
        if (info.title !== editableDataBeforeChanges.title) {
            GeoJSONUtils.setTitle(featureContainingOnlyChanges, info.title.trim(), language);
            hasChages = true;
        }
        if (info.description !== editableDataBeforeChanges.description) {
            GeoJSONUtils.setDescription(featureContainingOnlyChanges, info.description.trim(), language);
            hasChages = true;
        }
        if (info.icon !== editableDataBeforeChanges.icon || info.iconColor !== editableDataBeforeChanges.iconColor) {
            featureContainingOnlyChanges.properties.poiIcon = info.icon;
            featureContainingOnlyChanges.properties.poiIconColor = info.iconColor;
            featureContainingOnlyChanges.properties.poiCategory = info.category;
            hasChages = true;
        }
        const addedImages = info.imagesUrls.filter(u => u && !editableDataBeforeChanges.imagesUrls.includes(u));
        if (addedImages.length > 0) {
            featureContainingOnlyChanges.properties.poiAddedImages = addedImages;
            hasChages = true;
        }
        const removedImages = editableDataBeforeChanges.imagesUrls.filter(u => u && !info.imagesUrls.includes(u));
        if (removedImages.length > 0) {
            featureContainingOnlyChanges.properties.poiRemovedImages = removedImages;
            hasChages = true;
        }
        const addedUrls = info.urls.filter(u => u && !editableDataBeforeChanges.urls.includes(u))
            .map(u => GeoJSONUtils.encodeUrl(u));
        if (addedUrls.length > 0) {
            featureContainingOnlyChanges.properties.poiAddedUrls = addedUrls;
            hasChages = true;
        }
        const removedUrls = editableDataBeforeChanges.urls.filter(u => u && !info.urls.includes(u));
        if (removedUrls.length > 0) {
            featureContainingOnlyChanges.properties.poiRemovedUrls = removedUrls;
            hasChages = true;
        }
        if (!hasChages) {
            this.loggingService.info(`[POIs] No updates were made to feature with id ${originalId}, ` +
                "no need to add to queue");
            return;
        }
        await this.addPointToUploadQueue(featureContainingOnlyChanges);
    }

    public hasExtraData(feature: Immutable<GeoJSON.Feature>, language: string): boolean {
        return GeoJSONUtils.getDescription(feature, language) != null ||
            this.imageAttributinoService.getValidImageUrls(feature).length > 0 ||
            feature.properties["mtb:name"] != null;
    }

    public getLengthInMeters(feature: Immutable<GeoJSON.Feature>): number | null {
        if (feature.geometry.type === "LineString" || feature.geometry.type === "MultiLineString") {
            return SpatialHelper.getLengthInMetersForGeometry(feature.geometry);
        }
        return null;
    }

    public async createEditableDataAndMerge(feature: GeoJSON.Feature): Promise<EditablePublicPointData> {
        if (feature.properties.poiSource !== "OSM") {
            return null;
        }
        const originalFeature = structuredClone(feature);
        const markerData = this.store.selectSnapshot((s: ApplicationState) => s.poiState).uploadMarkerData;
        if (markerData != null) {
            this.mergeFeatureWithUploadMarker(feature, markerData);
            this.store.dispatch(new SetUploadMarkerDataAction(null));
        }
        const data = this.getUpdatableDataFromFeature(feature) as EditablePublicPointData;
        data.originalFeature = originalFeature;
        data.canEditTitle = !feature.properties["mtb:name"];
        data.id = this.getFeatureId(feature);
        data.category = feature.properties.poiCategory;
        data.isPoint = feature.geometry.type === "Point" || feature.geometry.type === "MultiPoint";
        if (feature.geometry.type === "Point" && markerData != null && data.id) {
            data.showLocationUpdate = !validateUuid(data.id);
            data.location = markerData.latlng;
        }
        return data;
    }

    /**
     * The description is read only in the UI language, without falling back to another one, so the
     * editor never offers a description the user can not read. It is an empty string rather than
     * undefined so that an untouched empty field does not count as a change and wipe the tag.
     */
    private getUpdatableDataFromFeature(feature: Immutable<GeoJSON.Feature>): UpdateablePublicPoiData {
        const language = this.resources.getCurrentLanguageCodeSimplified();
        return {
            description: feature.properties["description:" + language] || "",
            title: GeoJSONUtils.getTitle(feature, language),
            icon: feature.properties.poiIcon,
            iconColor: feature.properties.poiIconColor,
            imagesUrls: this.imageAttributinoService.getValidImageUrls(feature),
            urls: GeoJSONUtils.getUrls(feature)
        };
    }

    public getFeatureFromEditableData(info: EditablePublicPointData): GeoJSON.Feature {
        const feature: GeoJSON.Feature = {
            id: info.id,
            type: "Feature",
            geometry: undefined, // the geometry is calculated by the server from the location in the properties
            properties: {
                poiId: info.id,
                poiCategory: info.category,
                poiIcon: info.icon,
                poiIconColor: info.iconColor
            }
        };
        for (const imageUrl of info.imagesUrls) {
            GeoJSONUtils.setProperty(feature, "image", imageUrl);
        }
        const urls = info.urls.filter(u => u).map(u => GeoJSONUtils.encodeUrl(u));
        if (urls.length > 0) {
            feature.properties.website = urls.join(";");
        }
        const language = this.resources.getCurrentLanguageCodeSimplified();
        GeoJSONUtils.setDescription(feature, info.description, language);
        GeoJSONUtils.setTitle(feature, info.title, language);
        return feature;
    }

    public getFeatureId(feature: Immutable<GeoJSON.Feature>): string {
        if (feature.id) {
            return feature.id.toString();
        }
        return feature.id ?? feature.properties.poiId;
    }
}
