import { describe, beforeEach, it, expect, vi } from "vitest";
import { TestBed, inject } from "@angular/core/testing";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { provideStore, Store } from "@ngxs/store";

import { SearchResultsProvider } from "./search-results.provider";
import { GeoJsonParser } from "./geojson.parser";
import { RunningContextService } from "./running-context.service";
import { PoiService } from "./poi.service";
import { CoordinatesService } from "./coordinates.service";
import { ResourcesService } from "./resources.service";
import type { PoiProperties } from "./osm-tags.service";
import type { SearchResultsPointOfInterest } from "../models";

const RESIZABLE_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Spring.jpg";

function createTilePoi(title: string, lat: number, image: string, poiCategory = "Water"): GeoJSON.Feature<GeoJSON.Point, PoiProperties> {
    return {
        type: "Feature",
        geometry: { type: "Point", coordinates: [35, lat] },
        properties: {
            "name:en": title,
            identifier: "node_" + title,
            poiSource: "OSM",
            poiIcon: "icon-tint",
            poiIconColor: "blue",
            poiGeolocation: { lat, lng: 35 },
            poiCategory,
            image
        } as PoiProperties
    };
}

describe("SearchResultsProvider", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideStore([]),
                GeoJsonParser,
                SearchResultsProvider,
                CoordinatesService,
                { provide: RunningContextService, useValue: { isOnline: true } },
                {
                    provide: PoiService, useValue: {
                        getPoisWithImageAround: async (): Promise<GeoJSON.Feature<GeoJSON.Point, PoiProperties>[]> => [],
                        hasExtraData: () => true,
                        getPoisGeoJson: (): GeoJSON.FeatureCollection<GeoJSON.Point, PoiProperties> => ({ type: "FeatureCollection", features: [] }),
                        getPoisFromTiles: (): GeoJSON.Feature<GeoJSON.Point, PoiProperties>[] => []
                    }
                },
                {
                    provide: ResourcesService, useValue: {
                        getCurrentLanguageCodeSimplified: () => "en",
                        canResizeImage: (imageUrl: string) => imageUrl === RESIZABLE_IMAGE
                    }
                },
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting()
            ]
        });
    });

    it("Should get empty array in case of short search term", (inject([SearchResultsProvider, HttpTestingController],
        async (provider: SearchResultsProvider, mockBackend: HttpTestingController) => {
            const promise = provider.getResults("a", false, false);

            mockBackend.expectNone(_ => true);
            const results = await promise;
            expect(results.length).toBe(0);
        }
    )));

    it("Should get empty array in case of whitespace search term", (inject([SearchResultsProvider, HttpTestingController],
        async (provider: SearchResultsProvider, mockBackend: HttpTestingController) => {
            const promise = provider.getResults("   ", false, false);

            mockBackend.expectNone(_ => true);
            const results = await promise;
            expect(results.length).toBe(0);
        }
    )));

    it("Should get all coordinates results", (inject([SearchResultsProvider, HttpTestingController, Store],
        async (provider: SearchResultsProvider, mockBackend: HttpTestingController, store: Store) => {
            store.reset({
                locationState: {}
            })
            const promise = provider.getResults("32 35", false, false);

            mockBackend.expectNone(_ => true);
            const results = await promise;
            expect(results.length).toBe(1);
            expect(results[0].source).toBe("Coordinates");
        }
    )));

    it("Should get results for search term", (inject([SearchResultsProvider, HttpTestingController, Store],
        async (provider: SearchResultsProvider, mockBackend: HttpTestingController, store: Store) => {
            store.reset({
                locationState: { latitude: 32.1, longitude: 35.2, zoom: 12 }
            })
            const promise = provider.getResults("searchTerm", false, false);

            const request = await vi.waitFor(() => mockBackend.expectOne(() => true));
            expect(request.request.params.has("lat")).toBe(false);
            expect(request.request.params.has("lng")).toBe(false);
            expect(request.request.params.has("zoom")).toBe(false);
            request.flush([{ id: "42" } as SearchResultsPointOfInterest]);
            const results = await promise;
            expect(results.length).toBe(1);
        }
    )));

    it("Should send the map center when useMapCenter is true", (inject([SearchResultsProvider, HttpTestingController, Store],
        async (provider: SearchResultsProvider, mockBackend: HttpTestingController, store: Store) => {
            store.reset({
                locationState: { latitude: 32.1, longitude: 35.2, zoom: 12 }
            })
            const promise = provider.getResults("searchTerm", false, true);

            const request = await vi.waitFor(() => mockBackend.expectOne(() => true));
            expect(request.request.params.get("lat")).toBe("32.1");
            expect(request.request.params.get("lng")).toBe("35.2");
            expect(request.request.params.get("zoom")).toBe("12");
            request.flush([{ id: "42" } as SearchResultsPointOfInterest]);
            const results = await promise;
            expect(results.length).toBe(1);
        }
    )));

    it("Should return null in case of parallel requests", (inject([SearchResultsProvider, HttpTestingController, Store],
        async (provider: SearchResultsProvider, mockBackend: HttpTestingController, store: Store) => {
            store.reset({
                locationState: {}
            })
            const promise1 = provider.getResults("searchTerm1", true, false);
            const promise2 = provider.getResults("searchTerm2", false, false);

            (await vi.waitFor(() => mockBackend.expectOne(url => url.url.endsWith("searchTerm1")))).flush([{ id: "42" } as SearchResultsPointOfInterest]);
            mockBackend.match(url => url.url.endsWith("searchTerm2"))[0].flush([{ id: "43" } as SearchResultsPointOfInterest]);
            const results1 = await promise1;
            const results2 = await promise2;
            expect(results1).toBeNull();
            expect(results2.length).toBe(1);
        }
    )));

    it("Should return null for prefix search term in case of parallel requests and full searched returned later", (inject([SearchResultsProvider, HttpTestingController, Store],
        async (provider: SearchResultsProvider, mockBackend: HttpTestingController, store: Store) => {
            store.reset({
                locationState: {}
            });
            const promise1 = provider.getResults("searchTerm", true, false);
            const promise2 = provider.getResults("searchTerm", false, false);

            (await vi.waitFor(() => mockBackend.expectOne(url => url.url.endsWith("searchTerm") && url.params.get("prefix") === "true"))).flush([{ id: "42" } as SearchResultsPointOfInterest]);
            mockBackend.match(url => url.url.endsWith("searchTerm") && url.params.get("prefix") === "false")[0].flush([{ id: "42" } as SearchResultsPointOfInterest]);
            const results1 = await promise1;
            const results2 = await promise2;
            expect(results1.length).toBe(1);
            expect(results2.length).toBe(1);
        }
    )));

    it("Should return null for prefix search term in case of parallel requests and full searched returned earlier", (inject([SearchResultsProvider, HttpTestingController, Store],
        async (provider: SearchResultsProvider, mockBackend: HttpTestingController, store: Store) => {
            store.reset({
                locationState: {}
            });
            const promise1 = provider.getResults("searchTerm", true, false);
            const promise2 = provider.getResults("searchTerm", false, false);

            (await vi.waitFor(() => mockBackend.expectOne(url => url.url.endsWith("searchTerm") && url.params.get("prefix") === "false"))).flush([{ id: "42" } as SearchResultsPointOfInterest]);
            mockBackend.match(url => url.url.endsWith("searchTerm") && url.params.get("prefix") === "true")[0].flush([{ id: "42" } as SearchResultsPointOfInterest]);
            const results1 = await promise1;
            const results2 = await promise2;

            expect(results1).toBeNull();
            expect(results2.length).toBe(1);
        }
    )));

    it("Should return null for an older search term that returned after a newer one had already finished",
        (inject([SearchResultsProvider, HttpTestingController, Store],
            async (provider: SearchResultsProvider, mockBackend: HttpTestingController, store: Store) => {
                store.reset({
                    locationState: {}
                });
                const promise1 = provider.getResults("searchTer", true, false);
                const promise2 = provider.getResults("searchTerm", true, false);

                (await vi.waitFor(() => mockBackend.expectOne(url => url.url.endsWith("searchTerm")))).flush([{ id: "43" } as SearchResultsPointOfInterest]);
                const results2 = await promise2;
                mockBackend.match(url => url.url.endsWith("searchTer"))[0].flush([{ id: "42" } as SearchResultsPointOfInterest]);
                const results1 = await promise1;

                expect(results2.length).toBe(1);
                expect(results1).toBeNull();
            }
        )));

    it("Should return null for a search term that was shortened below the minimal length while in flight",
        (inject([SearchResultsProvider, HttpTestingController, Store],
            async (provider: SearchResultsProvider, mockBackend: HttpTestingController, store: Store) => {
                store.reset({
                    locationState: {}
                });
                const promise1 = provider.getResults("searchTerm", true, false);
                const results2 = await provider.getResults("se", true, false);

                (await vi.waitFor(() => mockBackend.expectOne(url => url.url.endsWith("searchTerm")))).flush([{ id: "42" } as SearchResultsPointOfInterest]);
                const results1 = await promise1;

                expect(results2.length).toBe(0);
                expect(results1).toBeNull();
            }
        ))
    );

    it("Should suggest the closest places to the map center that have an image that can be shown small",
        inject([SearchResultsProvider, PoiService, Store], async (provider: SearchResultsProvider, poiService: PoiService, store: Store) => {
            store.reset({
                locationState: { latitude: 32, longitude: 35, zoom: 12 }
            });
            const getPoisWithImageAround = vi.spyOn(poiService, "getPoisWithImageAround").mockResolvedValue([
                createTilePoi("Farthest", 32.07, RESIZABLE_IMAGE),
                createTilePoi("Fifth", 32.05, RESIZABLE_IMAGE),
                createTilePoi("First", 32.001, RESIZABLE_IMAGE),
                createTilePoi("Heavy image", 32.0001, "https://example.com/full-size.jpg"),
                createTilePoi("", 32.0002, RESIZABLE_IMAGE),
                createTilePoi("Third", 32.03, RESIZABLE_IMAGE),
                createTilePoi("Second", 32.02, RESIZABLE_IMAGE),
                createTilePoi("Fourth", 32.04, RESIZABLE_IMAGE)
            ]);

            const results = await provider.getNearbyResults();

            expect(getPoisWithImageAround).toHaveBeenCalledWith({ lat: 32, lng: 35 }, 12);
            // The heavy image can not be shrunk and the untitled place has nothing to show, though both are the closest
            expect(results.map(r => r.title)).toEqual(["First", "Second", "Third", "Fourth", "Fifth"]);
            expect(results[0]).toEqual({
                id: "node_First",
                source: "OSM",
                title: "First",
                displayName: "First",
                icon: "icon-tint",
                iconColor: "blue",
                location: { lat: 32.001, lng: 35 },
                description: "",
                hasExtraData: true,
                image: RESIZABLE_IMAGE
            });
        })
    );

    it("Should list the closest named places with an image among the points the map shows in view",
        inject([SearchResultsProvider, PoiService, Store], (provider: SearchResultsProvider, poiService: PoiService, store: Store) => {
            store.reset({
                locationState: { latitude: 32, longitude: 35, zoom: 12 }
            });
            vi.spyOn(poiService, "getPoisGeoJson").mockReturnValue({
                type: "FeatureCollection",
                features: [
                    createTilePoi("Spring", 32.02, RESIZABLE_IMAGE),
                    createTilePoi("Well", 32.01, RESIZABLE_IMAGE),
                    createTilePoi("Behind the panel", 32.001, RESIZABLE_IMAGE),
                    createTilePoi("", 32.005, RESIZABLE_IMAGE),
                    createTilePoi("Heavy image", 32.0001, "https://example.com/full-size.jpg")
                ]
            });

            const results = provider.getNearbyPlaces(latlng => latlng.lat !== 32.001);

            expect(results.map(r => r.title)).toEqual(["Well", "Spring"]);
        })
    );

    it("Should tell why there are no places nearby",
        inject([SearchResultsProvider, PoiService, Store], (provider: SearchResultsProvider, poiService: PoiService, store: Store) => {
            const getPoisFromTiles = vi.spyOn(poiService, "getPoisFromTiles");
            const isInView = () => true;
            function reasonFor(zoom: number, visiblePoisCategories: string[], pois: GeoJSON.Feature<GeoJSON.Point, PoiProperties>[]) {
                store.reset({ locationState: { latitude: 32, longitude: 35, zoom }, layersState: { visiblePoisCategories } });
                getPoisFromTiles.mockReturnValue(pois);
                return provider.getNoNearbyPlacesReason(isInView);
            }

            expect(reasonFor(9, ["Water"], [])).toBe("zoom-in");
            expect(reasonFor(12, [], [])).toBe("no-categories");
            expect(reasonFor(12, ["Water"], [createTilePoi("Ruins", 32.01, RESIZABLE_IMAGE, "Historic")])).toBe("other-categories");
            // An unnamed place with a photo is not listed, so it is not a place the list misses
            expect(reasonFor(12, ["Water"], [createTilePoi("Well", 32.01, null), createTilePoi("", 32.02, RESIZABLE_IMAGE)])).toBe("no-photos");
            expect(reasonFor(12, ["Water"], [createTilePoi("Ruins", 32.01, null, "Historic")])).toBe("no-places");
        })
    );
});
