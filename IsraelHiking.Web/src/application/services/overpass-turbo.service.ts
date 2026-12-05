import { inject, Service } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { firstValueFrom, timeout } from "rxjs";
import type { GetResourceResponse } from "maplibre-gl";

import { SpatialHelper } from "./spatial.helper";
import { Urls } from "../urls";
import type { LatLngAltTime } from "../models";

type OsmResponse = {
    elements: { type: string, id: string }[];
}


@Service()
export class OverpassTurboService {

    private readonly httpClient = inject(HttpClient);

    /**
     * Handles the "overpass" protocol, registered by the map service.
     */
    public async getOverpassResults(url: string): Promise<GetResourceResponse<GeoJSON.FeatureCollection>> {
        if (url.startsWith("overpass://s/")) {
            const unshortenAddress = Urls.baseAddress + "/unshorten/overpass-turbo.eu/s/" + url.replace("overpass://s/", "");
            const overpassUrl = await firstValueFrom(this.httpClient.get(unshortenAddress, { responseType: "text" }));
            url = overpassUrl.trim().replace("https://overpass-turbo.eu/?Q=", "");
        }
        let query = decodeURIComponent(url.replace("overpass://Q/", "").replace("overpass://", ""));
        if (!query.startsWith("[out: ")) {
            query = `[out: json];${query}`;
        }
        if (!query.match(/out.*geom;/)) {
            query += "out geom;";
        }
        const content = await firstValueFrom(this.httpClient.post<Record<string, unknown>>(Urls.overpassApi, query).pipe(timeout(20000)));
        const geojson = await this.toGeoJson(content);
        return { data: geojson };
    }

    public async getFeature(type: string, id: string): Promise<GeoJSON.Feature> {
        const address = Urls.osmApi + type + "/" + id + (type !== "node" ? "/full" : "") + ".json";
        const content = await firstValueFrom(this.httpClient.get<OsmResponse>(address).pipe(timeout(6000)));
        if (type === "relation") {
            await this.handleNestedRelations(id, content, new Set<string>());
        }
        return await this.processFeature(content, `${type}/${id}`);
    }

    /**
     * This method does a deep recursion to get all nested relations
     * @param id the id of the relation
     * @param content the content of the relation from OSM API
     * @param visited a set of already visited relations to avoid loops
     * @returns it doesn't return anything, it just updates the content object with all nested relations
     */
    private async handleNestedRelations(id: string, content: OsmResponse, visited: Set<string>): Promise<void> {
        if (visited.has(id)) {
            return;
        }
        visited.add(id);
        const nestedRelations = content.elements.filter(e => e.type === "relation" && e.id.toString() !== id.toString());
        if (nestedRelations.length === 0) {
            return;
        }
        for (const relation of nestedRelations) {
            const nestedContent = await firstValueFrom(this.httpClient.get<OsmResponse>(Urls.osmApi + "relation/" + relation.id + "/full.json").pipe(timeout(6000)));
            await this.handleNestedRelations(relation.id, nestedContent, visited);
            content.elements.push(...nestedContent.elements);
        }
    }

    private async getFeatureFromQuery(query: string, timeoutInMilliseconds = 2000): Promise<GeoJSON.Feature> {
        try {
            const json = await firstValueFrom(this.httpClient.post<Record<string, unknown>>(Urls.overpassApi, `[out: json];${query}out geom;`).pipe(timeout(timeoutInMilliseconds)));
            return await this.processFeature(json);
        } catch {
            return null;
        }
    }

    /**
     * Converts an OSM or Overpass json response to geojson. The converter is imported on first use to keep it
     * out of the initial bundle, as it is only needed once the user opens a feature or an overpass layer.
     */
    private async toGeoJson(content: Record<string, unknown>): Promise<GeoJSON.FeatureCollection> {
        const { default: osmtogeojson } = await import("osm2geojson-lite/json");
        return osmtogeojson(content, { completeFeature: true, excludeWay: false }) as GeoJSON.FeatureCollection;
    }

    /**
     * The response has a feature of each member with tags of its own as well, such as the label node of a boundary,
     * so the feature of the element that was asked for is the one returned, and the first one only when it is not there.
     */
    private async processFeature(content: Record<string, unknown>, featureId?: string): Promise<GeoJSON.Feature> {
        const geojson = await this.toGeoJson(content);
        if (geojson.features.length === 1 && geojson.features[0].geometry.type !== "MultiLineString") {
            return geojson.features[0];
        }
        if (geojson.features.length === 1 && geojson.features[0].geometry.type === "MultiLineString") {
            geojson.features[0].geometry = SpatialHelper.mergeLines(geojson.features[0].geometry.coordinates.map(l => ({ type: "LineString", coordinates: l })));
            return geojson.features[0];
        }
        const feature = geojson.features.find(f => f.id === featureId) ?? geojson.features[0];
        let hasPolygon = false;
        const allLines = geojson.features.reduce((acc, f) => {
            if (f.geometry.type === "MultiLineString") {
                acc.push(...f.geometry.coordinates);
            } else if (f.geometry.type === "LineString") {
                acc.push(f.geometry.coordinates);
            } else if (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon") {
                hasPolygon = true;
            }
            return acc;
        }, [] as GeoJSON.Position[][]);
        if (allLines.length === 0 || hasPolygon) {
            return feature;
        }
        feature.geometry = SpatialHelper.mergeLines(allLines.map(l => ({ type: "LineString", coordinates: l })));
        return feature;
    }

    public async getLongWay(id: string, name: string, isWaterway: boolean, isMtbRoute: boolean): Promise<GeoJSON.Feature> {
        const quotedName = name.replace(/"/g, "\\\"")
        const query = `
        way(${id});
        complete
        {
          way(around:30)
            [${isWaterway ? "waterway" : "highway"}]
            ["${isMtbRoute ? "mtb:name" : "name"}"="${quotedName}"];
        }`;
        return await this.getFeatureFromQuery(query);
    }

    public async getPlaceGeometry(nodeId: string): Promise<GeoJSON.Feature> {
        const query = `
        node(${nodeId}) -> .p;
        (
        rel(bn.p)[name][type~"^(boundary|multipolygon)$"]
            (if: t["name"] == p.u(t["name"]));

        wr(around.p:50000)[name][place]
            (if: t["name"]  == p.u(t["name"]))
            (if: t["place"] == p.u(t["place"]));
        );`
        return await this.getFeatureFromQuery(query);
    }

    public async getPointsInArea(latLng: LatLngAltTime): Promise<GeoJSON.FeatureCollection<GeoJSON.Point>> {
        const distanceInDegrees = 0.00045; // about 50 meters
        const query = `
        [out:json];
        node(${latLng.lat - distanceInDegrees}, ${latLng.lng - distanceInDegrees}, ${latLng.lat + distanceInDegrees}, ${latLng.lng + distanceInDegrees})(if:count_tags() > 0);
        out geom qt;
        `;
        const json = await firstValueFrom(this.httpClient.post<Record<string, unknown>>(Urls.overpassApi, query).pipe(timeout(3000)));
        return await this.toGeoJson(json) as GeoJSON.FeatureCollection<GeoJSON.Point>;
    }
}
