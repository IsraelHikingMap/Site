import { inject, Service } from "@angular/core";
import { HttpClient, HttpParams } from "@angular/common/http";
import { timeout } from "rxjs/operators";
import { firstValueFrom } from "rxjs";
import { Store } from "@ngxs/store";

import { CoordinatesService } from "./coordinates.service";
import { RouteStrings, getIdFromLatLng } from "./hash.service";
import { ResourcesService } from "./resources.service";
import { ImageAttributionService } from "./image-attribution.service";
import { PoiService } from "./poi.service";
import { GeoJSONUtils } from "./geojson-utils";
import { SpatialHelper } from "./spatial.helper";
import { Urls } from "../urls";
import { POINTS_OF_INTEREST_CATEGORIES } from "../reducers/initial-state";
import type { PoiProperties } from "./osm-tags.service";
import type { ApplicationState, LatLngAltTime, SearchResultsPointOfInterest } from "../models";

/** What keeps the list of the places nearby empty: the zoom, the categories or no places with a photo in view */
export type NoNearbyPlacesReason = "zoom-in" | "no-categories" | "other-categories" | "no-places";

const PREFIX_RANK = 0;
const FULL_RANK = 1;
const NEARBY_RESULTS_COUNT = 5;
const NEARBY_PLACES_COUNT = 10;

@Service()
export class SearchResultsProvider {

    /** A shorter term matches too much of the world to be worth a request */
    public static readonly MIN_SEARCH_TERM_LENGTH = 3;

    private readonly httpClient = inject(HttpClient);
    private readonly coordinatesService = inject(CoordinatesService);
    private readonly resources = inject(ResourcesService);
    private readonly store = inject(Store);
    private readonly poiService = inject(PoiService);
    private readonly imageAttributionService = inject(ImageAttributionService);

    /**
     * The term of the most recently started search, and the rank of the best results already
     * returned for it, so that a stale response never overwrites a fresher one.
     * A term is searched twice - once as a prefix for fast results and once in full for accurate
     * ones - so the full results (rank 1) supersede the prefix results (rank 0) for the same term.
     * Note that these are shared by all the consumers of this service, which currently has a
     * single one, adding another one will make them invalidate each other's results.
     */
    private latestTerm: string = null;
    private latestReturnedRank = PREFIX_RANK - 1;

    public async getResults(searchTerm: string, isPrefix: boolean, useMapCenter: boolean): Promise<SearchResultsPointOfInterest[]> {
        const searchWithoutBadCharacters = searchTerm.replace("/", " ").replace("\t", " ").trim();
        if (searchWithoutBadCharacters !== this.latestTerm) {
            this.latestTerm = searchWithoutBadCharacters;
            this.latestReturnedRank = PREFIX_RANK - 1;
        }
        if (searchWithoutBadCharacters.length < SearchResultsProvider.MIN_SEARCH_TERM_LENGTH) {
            return [];
        }

        const latlng = await this.coordinatesService.parseCoordinates(searchWithoutBadCharacters);
        if (latlng) {
            const id = getIdFromLatLng(latlng);
            return [{
                id,
                displayName: searchWithoutBadCharacters || id,
                title: id,
                source: RouteStrings.COORDINATES,
                icon: "icon-globe",
                iconColor: "black",
                location: latlng,
                description: "",
                hasExtraData: false,
                image: null
            }];
        }
        let params = new HttpParams()
            .set("language", this.resources.getCurrentLanguageCodeSimplified())
            .set("prefix", isPrefix);
        if (useMapCenter) {
            const location = this.store.selectSnapshot((state: ApplicationState) => state.locationState);
            params = params
                .set("lat", location.latitude)
                .set("lng", location.longitude)
                .set("zoom", location.zoom);
        }
        const results = await firstValueFrom(this.httpClient.get<SearchResultsPointOfInterest[]>(Urls.search + encodeURIComponent(searchWithoutBadCharacters), {
            params
        }).pipe(timeout(5000)));
        if (searchWithoutBadCharacters !== this.latestTerm) {
            // A newer term was searched while this request was in flight - ignore this stale response
            return null;
        }
        const rank = isPrefix ? PREFIX_RANK : FULL_RANK;
        if (rank < this.latestReturnedRank) {
            // Better results for this term were already returned - don't downgrade them
            return null;
        }
        this.latestReturnedRank = rank;
        return results;

        // HM TODO: think if there's a way to have offline search results
    }

    /**
     * The places closest to the map center with an image that can be shown small, for the search to suggest before
     * anything is typed. They are read from the points tiles around the center, mostly the ones the map already loaded,
     * so they rarely cost a request and are there offline as well.
     */
    public async getNearbyResults(): Promise<SearchResultsPointOfInterest[]> {
        const language = this.resources.getCurrentLanguageCodeSimplified();
        const location = this.store.selectSnapshot((state: ApplicationState) => state.locationState);
        const pois = await this.poiService.getPoisWithImageAround({ lat: location.latitude, lng: location.longitude }, location.zoom);
        return this.getClosestWithImage(pois.filter(poi => GeoJSONUtils.getTitle(poi, language)), NEARBY_RESULTS_COUNT);
    }

    /**
     * The named places with a photo among the points the map shows, closest to its center first, for the list of the places
     * around. A point the map shows can still be out of sight, behind the list itself, which is what `isInView` tells.
     */
    public getNearbyPlaces(isInView: (latlng: LatLngAltTime) => boolean): SearchResultsPointOfInterest[] {
        const language = this.resources.getCurrentLanguageCodeSimplified();
        const pois = this.poiService.getPoisGeoJson().features
            .filter(poi => GeoJSONUtils.getTitle(poi, language) && isInView(poi.properties.poiGeolocation));
        return this.getClosestWithImage(pois, NEARBY_PLACES_COUNT);
    }

    /** Why {@link getNearbyPlaces} found nothing, so the list can tell whether to zoom in, select a category or move the map */
    public getNoNearbyPlacesReason(isInView: (latlng: LatLngAltTime) => boolean): NoNearbyPlacesReason {
        if (this.store.selectSnapshot((state: ApplicationState) => state.locationState).zoom < PoiService.POINTS_TILES_MIN_ZOOM) {
            return "zoom-in";
        }
        const categories = this.store.selectSnapshot((state: ApplicationState) => state.layersState.visiblePoisCategories);
        if (categories.length === 0) {
            return "no-categories";
        }
        const language = this.resources.getCurrentLanguageCodeSimplified();
        const isInOtherCategories = this.poiService.getPoisFromTiles([this.resources.globalPointsExternalLayer, this.resources.globalPointsLayer])
            .some(poi => GeoJSONUtils.getTitle(poi, language) && this.imageAttributionService.isValidImageUrl(poi.properties.image) &&
                POINTS_OF_INTEREST_CATEGORIES.some(category => category.name === poi.properties.poiCategory) &&
                isInView(poi.properties.poiGeolocation));
        return isInOtherCategories ? "other-categories" : "no-places";
    }

    private getClosestWithImage(pois: GeoJSON.Feature<GeoJSON.Point, PoiProperties>[], count: number): SearchResultsPointOfInterest[] {
        const language = this.resources.getCurrentLanguageCodeSimplified();
        const location = this.store.selectSnapshot((state: ApplicationState) => state.locationState);
        const center = { lat: location.latitude, lng: location.longitude };
        return pois
            .filter(poi => this.imageAttributionService.isValidImageUrl(poi.properties.image))
            .map(poi => ({ poi, distance: SpatialHelper.getDistanceInMeters(center, poi.properties.poiGeolocation) }))
            .sort((a, b) => a.distance - b.distance)
            .slice(0, count)
            .map(({ poi }) => this.toSearchResultsPointOfInterest(poi, language));
    }

    /** A POI the map holds as a search result, so a list of the map's points shows them the way the search shows its places */
    public toSearchResultsPointOfInterest(poi: GeoJSON.Feature, language: string): SearchResultsPointOfInterest {
        const title = GeoJSONUtils.getTitle(poi, language);
        return {
            id: poi.properties.identifier,
            source: poi.properties.poiSource,
            title,
            displayName: title,
            icon: poi.properties.poiIcon,
            iconColor: poi.properties.poiIconColor,
            location: poi.properties.poiGeolocation,
            description: GeoJSONUtils.getDescription(poi, language) ?? "",
            hasExtraData: this.poiService.hasExtraData(poi, language),
            image: poi.properties.image
        };
    }
}
