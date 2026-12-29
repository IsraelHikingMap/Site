import { describe, beforeEach, vi, it, expect } from "vitest";
import { TestBed, inject } from "@angular/core/testing";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { provideStore, Store } from "@ngxs/store";
import { featureFilter } from "@maplibre/maplibre-gl-style-spec";
import { v4 as uuidv4 } from "uuid";
import { fromGeojsonVt } from "@maplibre/vt-pbf";
import type { GeoJSONFeature } from "maplibre-gl";

import { ResourcesService } from "./resources.service";
import { WhatsAppService } from "./whatsapp.service";
import { RunningContextService } from "./running-context.service";
import { PoiService } from "./poi.service";
import { HashService, PoiRouteUrlInfo, RouteStrings } from "./hash.service";
import { DatabaseService } from "./database.service";
import { LoggingService } from "./logging.service";
import { FileService } from "./file.service";
import { ToastService } from "./toast.service";
import { MapService } from "./map.service";
import { OverpassTurboService } from "./overpass-turbo.service";
import { INatureService } from "./inature.service";
import { WikidataService } from "./wikidata.service";
import { ImageAttributionService } from "./image-attribution.service";
import { ShareUrlsService } from "./share-urls.service";
import { GeoJSONUtils } from "./geojson-utils";
import { GeoJsonParser } from "./geojson.parser";
import { Urls } from "../urls";
import { LayersReducer } from "../reducers/layers.reducer";
import { AddToPoiQueueAction, OfflineReducer } from "../reducers/offline.reducer";
import { ConfigurationReducer } from "../reducers/configuration.reducer";
import type { UserInfo, ApplicationState, LatLngAltTime } from "../models";

/** Encodes the given points, all at the middle of the tile, the way the server makes the points tiles */
function createPointsTile(layers: Record<string, { id: number; tags: Record<string, string> }[]>): ArrayBuffer {
    const tileLayers = Object.fromEntries(Object.entries(layers).map(([name, features]) =>
        [name, { features: features.map(feature => ({ ...feature, type: 1, geometry: [[2048, 2048]] })) }]));
    const bytes = fromGeojsonVt(tileLayers as unknown as Parameters<typeof fromGeojsonVt>[0]);
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

describe("Poi Service", () => {
    beforeEach(() => {
        const hashService = {
            getFullUrlFromPoiId: (s: PoiRouteUrlInfo) => s.source + "/" + s.id
        };
        const fileServiceMock = {
            deleteFileFromCache: () => Promise.resolve()
        };
        const databaseServiceMock = {
            getPoisForClustering: () => Promise.resolve([]),
            addPoiToUploadQueue: () => Promise.resolve(),
            getPoiById: () => Promise.resolve(),
            deletePois: vi.fn().mockReturnValue(Promise.resolve()),
            storePois: vi.fn().mockReturnValue(Promise.resolve()),
            storeImages: vi.fn().mockReturnValue(Promise.resolve())
        } as unknown as DatabaseService;
        const mapServiceMock = {
            getFeaturesFromTiles: () => [] as GeoJSONFeature[],
            initializationPromise: Promise.resolve()
        };
        const loggingService = {
            info: () => { },
            warning: () => { },
            debug: () => { }
        };
        TestBed.configureTestingModule({
            providers: [
                provideStore([
                    LayersReducer,
                    OfflineReducer,
                    ConfigurationReducer
                ]),
                {
                    provide: ResourcesService,
                    useValue: {
                        getCurrentLanguageCodeSimplified: () => "he"
                    }
                },
                { provide: HashService, useValue: hashService },
                { provide: ToastService, useValue: {} },
                { provide: FileService, useValue: fileServiceMock },
                { provide: DatabaseService, useValue: databaseServiceMock },
                { provide: MapService, useValue: mapServiceMock },
                { provide: LoggingService, useValue: loggingService },
                {
                    provide: ShareUrlsService,
                    useValue: {
                        getImageUrlFromShareId: () => Promise.resolve("image-url")
                    }
                },
                {
                    provide: OverpassTurboService,
                    useValue: {
                        getLongWay: () => Promise.resolve(null)
                    }
                },
                {
                    provide: INatureService,
                    useValue: {
                        enritchFeatureFromINature: () => Promise.resolve()
                    }
                },
                {
                    provide: WikidataService,
                    useValue: {
                        enritchFeatureFromWikimedia: () => Promise.resolve()
                    }
                },
                {
                    provide: ImageAttributionService,
                    useValue: {
                        getValidImageUrls: (f: GeoJSON.Feature) => Object.keys(f.properties)
                            .filter(k => k.startsWith("image")).map(k => f.properties[k])
                    }
                },
                GeoJsonParser,
                RunningContextService,
                WhatsAppService,
                PoiService,
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting()
            ]
        });
    });

    it("Should initialize", inject([PoiService, Store],
        async (poiService: PoiService, store: Store) => {
            store.reset({
                userState: { userInfo: null },
                layersState: {
                    visiblePoisCategories: []
                },
                offlineState: {
                    uploadPoiQueue: []
                }
            });
            poiService.initialize();

            expect(poiService.getPoisGeoJson().features.length).toBe(0);
        }
    ));

    it("Should get POIs from tiles", inject([PoiService, Store, RunningContextService, MapService],
        async (poiService: PoiService, store: Store, runningContextService: RunningContextService, mapServiceMock: MapService) => {
            store.reset({
                layersState: {
                    visiblePoisCategories: ["Water"]
                },
                configuration: {},
                offlineState: {
                    uploadPoiQueue: []
                }
            });

            (runningContextService as { isIFrame: boolean }).isIFrame = false;
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "Point",
                        coordinates: [0, 0]
                    },
                    properties: {
                        natural: "spring",
                        "name:he": "name",
                        "name:en": "name"
                    }
                }, {
                    id: "21",
                    geometry: {
                        type: "Point",
                        coordinates: [0, 0]
                    },
                    properties: {
                        natural: "spring",
                        "name:ru": "name"
                    }
                }
            ] as unknown as GeoJSONFeature[];

            expect(poiService.getPoisGeoJson().features.length).toBe(1);
        }
    ));

    it("Should get POIs from tiles based on language", inject([PoiService, Store, RunningContextService, MapService],
        async (poiService: PoiService, store: Store, runningContextService: RunningContextService, mapServiceMock: MapService) => {
            store.reset({
                layersState: {
                    visiblePoisCategories: ["Water"]
                },
                configuration: {
                    language: "he"
                },
                offlineState: {
                    uploadPoiQueue: []
                }
            });

            (runningContextService as { isIFrame: boolean }).isIFrame = false;
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "Point",
                        coordinates: [0, 0]
                    },
                    properties: {
                        natural: "spring",
                        "name:he": "name",
                        "name:en": "name"
                    }
                },
                {
                    id: "21",
                    geometry: {
                        type: "MultiLineString",
                        coordinates: [[[1, 1], [2, 2]]]
                    },
                    properties: {
                        natural: "spring",
                        "name:he": "name"
                    }
                }
            ] as unknown as GeoJSONFeature[];

            expect(poiService.getPoisGeoJson().features.length).toBe(2);
            expect(poiService.getPoisGeoJson().features.every((f) => f.geometry.type === "Point")).toBeTruthy();
            expect(poiService.getPoisGeoJson().features[1].geometry.coordinates).toEqual([1, 1]);
        }
    ));

    it("Should get the POIs with an image of the four points tiles closest to a location, skipping a tile that can not be read",
        inject([PoiService, DatabaseService], async (poiService: PoiService, databaseService: DatabaseService) => {
            const spring = { id: 111, tags: { "name:en": "Spring", image: "https://upload.wikimedia.org/spring.jpg" } };
            const centerTile = createPointsTile({
                global_points: [spring, { id: 121, tags: { "name:en": "Bench" } }],
                external: [{ id: 1, tags: { identifier: "Q42", poiSource: "Wikidata", "name:en": "Ruin", image: "https://upload.wikimedia.org/ruin.jpg" } }]
            });
            const neighborTile = createPointsTile({ global_points: [spring] });
            const getSliceTile = vi.fn(async (url: string) => {
                if (url.endsWith("/14/9784/6653.mvt")) {
                    return { data: centerTile };
                }
                if (url.endsWith("/14/9785/6653.mvt")) {
                    return { data: neighborTile };
                }
                throw new Error("Not on the server");
            });
            databaseService.getSliceTile = getSliceTile;

            const pois = await poiService.getPoisWithImageAround({ lat: 32, lng: 35 }, 16.5);

            // The center is closer to the tiles east and north of its own, and a place on the edge of two tiles is in both
            expect(getSliceTile.mock.calls.map(([url]) => url.split("/").slice(-3).join("/"))).toEqual([
                "14/9784/6652.mvt", "14/9785/6652.mvt", "14/9784/6653.mvt", "14/9785/6653.mvt"
            ]);
            expect(pois.map(poi => poi.properties.poiId)).toEqual(["OSM_node_11", "Wikidata_Q42"]);
            expect(pois[0].properties.poiGeolocation.lng).toBeCloseTo(9784.5 / 16384 * 360 - 180, 6);
        }));

    it("Should read the points tiles of the zoom the map shows them at", inject([PoiService, DatabaseService],
        async (poiService: PoiService, databaseService: DatabaseService) => {
            const getSliceTile = vi.fn(async (_url: string) => ({ data: createPointsTile({}) }));
            databaseService.getSliceTile = getSliceTile;

            await poiService.getPoisWithImageAround({ lat: 32, lng: 35 }, 12.7);

            expect(getSliceTile.mock.calls.every(([url]) => url.includes("/global_points/12/"))).toBeTruthy();
        }
    ));

    it("Should read no points tiles when zoomed out below the zoom they are made for", inject([PoiService, DatabaseService],
        async (poiService: PoiService, databaseService: DatabaseService) => {
            databaseService.getSliceTile = vi.fn();

            expect(await poiService.getPoisWithImageAround({ lat: 32, lng: 35 }, 9.9)).toEqual([]);
            expect(databaseService.getSliceTile).not.toHaveBeenCalled();
        }
    ));

    it("Should not get public routes for empty categories", inject([PoiService, Store, MapService],
        async (poiService: PoiService, store: Store, mapServiceMock: MapService) => {
            store.reset({
                configuration: {
                    language: "he"
                }
            });
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "LineString",
                        coordinates: [[0, 0], [1, 1]]
                    },
                    properties: {
                        poiId: "42",
                        poiCategory: "Hiking",
                        poiIconColor: "black",
                        poiIcon: "icon-hike",
                        poiLength: 10000,
                        poiDifficulty: "Hard",
                        name: "line",
                        "name:he": "line"
                    }
                }
            ] as unknown as GeoJSONFeature[];

            expect((await poiService.getPublicRoutes({ categories: [], lengthRange: [0, 50], difficulty: ["Hard", "Easy"], userId: "" }, poiService.getPoisFromTiles(["points"]))).features.length).toBe(0);
        }
    ));

    it("Should not get public routes with unselected category", inject([PoiService, Store, MapService],
        async (poiService: PoiService, store: Store, mapServiceMock: MapService) => {
            store.reset({
                configuration: {
                    language: "he"
                }
            });
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "LineString",
                        coordinates: [[0, 0], [1, 1]]
                    },
                    properties: {
                        poiId: "42",
                        poiCategory: "Hiking",
                        poiIconColor: "black",
                        poiIcon: "icon-hike",
                        poiLength: 10000,
                        poiDifficulty: "Hard",
                        name: "line",
                        "name:he": "line"
                    }
                }
            ] as unknown as GeoJSONFeature[];
            expect((await poiService.getPublicRoutes({ categories: ["Bicycle"], lengthRange: [0, 50], difficulty: ["Hard", "Easy"], userId: "" }, poiService.getPoisFromTiles(["points"]))).features.length).toBe(0);
        }
    ));

    it("Should not get public routes with unselected difficulty", inject([PoiService, Store, MapService],
        async (poiService: PoiService, store: Store, mapServiceMock: MapService) => {
            store.reset({
                configuration: {
                    language: "he"
                }
            });
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "LineString",
                        coordinates: [[0, 0], [1, 1]]
                    },
                    properties: {
                        poiId: "42",
                        poiCategory: "Hiking",
                        poiIconColor: "black",
                        poiIcon: "icon-hike",
                        poiLength: 10000,
                        poiDifficulty: "Hard",
                        name: "line",
                        "name:he": "line"
                    }
                }
            ] as unknown as GeoJSONFeature[];
            expect((await poiService.getPublicRoutes({ categories: ["Hiking"], lengthRange: [0, 50], difficulty: ["Easy"], userId: "" }, poiService.getPoisFromTiles(["points"]))).features.length).toBe(0);
        }
    ));

    it("Should not get public routes without a difficulty when unknown is unselected", inject([PoiService, Store, MapService],
        async (poiService: PoiService, store: Store, mapServiceMock: MapService) => {
            store.reset({
                configuration: {
                    language: "he"
                }
            });
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "LineString",
                        coordinates: [[0, 0], [1, 1]]
                    },
                    properties: {
                        poiId: "42",
                        poiCategory: "Hiking",
                        poiIconColor: "black",
                        poiIcon: "icon-hike",
                        poiLength: 10000,
                        name: "line",
                        "name:he": "line"
                    }
                }
            ] as unknown as GeoJSONFeature[];
            const pois = poiService.getPoisFromTiles(["points"]);
            expect((await poiService.getPublicRoutes({ categories: ["Hiking"], lengthRange: [0, 50], difficulty: ["Easy"], userId: "" }, pois)).features.length).toBe(0);
            expect((await poiService.getPublicRoutes({ categories: ["Hiking"], lengthRange: [0, 50], difficulty: ["Unknown"], userId: "" }, pois)).features.length).toBe(1);
        }
    ));

    it("Should not get public routes with too short length", inject([PoiService, Store, MapService],
        async (poiService: PoiService, store: Store, mapServiceMock: MapService) => {
            store.reset({
                configuration: {
                    language: "he",
                    unit: "metric"
                }
            });
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "LineString",
                        coordinates: [[0, 0], [1, 1]]
                    },
                    properties: {
                        poiId: "42",
                        poiCategory: "Hiking",
                        poiIconColor: "black",
                        poiIcon: "icon-hike",
                        poiLength: 10000,
                        poiDifficulty: "Hard",
                        name: "line",
                        "name:he": "line"
                    }
                }
            ] as unknown as GeoJSONFeature[];
            expect((await poiService.getPublicRoutes({ categories: ["Hiking"], lengthRange: [15, 50], difficulty: ["Hard"], userId: "" }, poiService.getPoisFromTiles(["points"]))).features.length).toBe(0);
        }
    ));

    it("Should not get public routes with too long length", inject([PoiService, Store, MapService],
        async (poiService: PoiService, store: Store, mapServiceMock: MapService) => {
            store.reset({
                configuration: {
                    language: "he",
                    unit: "metric"
                }
            });
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "LineString",
                        coordinates: [[0, 0], [1, 1]]
                    },
                    properties: {
                        poiId: "42",
                        poiCategory: "Hiking",
                        poiIconColor: "black",
                        poiIcon: "icon-hike",
                        poiLength: 10000,
                        poiDifficulty: "Hard",
                        name: "line",
                        "name:he": "line"
                    }
                }
            ] as unknown as GeoJSONFeature[];
            expect((await poiService.getPublicRoutes({ categories: ["Hiking"], lengthRange: [0, 5], difficulty: ["Hard"], userId: "" }, poiService.getPoisFromTiles(["points"]))).features.length).toBe(0);
        }
    ));

    it("Should not get public routes for incorrect user id", inject([PoiService, Store, MapService],
        async (poiService: PoiService, store: Store, mapServiceMock: MapService) => {
            store.reset({
                configuration: {
                    language: "he"
                }
            });
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "LineString",
                        coordinates: [[0, 0], [1, 1]]
                    },
                    properties: {
                        poiId: "42",
                        poiCategory: "Hiking",
                        poiIconColor: "black",
                        poiIcon: "icon-hike",
                        poiLength: 10000,
                        poiDifficulty: "Hard",
                        osmUserId: "123",
                        name: "line",
                        "name:he": "line"
                    }
                }
            ] as unknown as GeoJSONFeature[];
            expect((await poiService.getPublicRoutes({ categories: ["Hiking"], lengthRange: [0, 50], difficulty: ["Hard", "Easy"], userId: "42" }, poiService.getPoisFromTiles(["points"]))).features.length).toBe(0);
        }
    ));

    it("Should get public routes for tiles", inject([PoiService, Store, MapService],
        async (poiService: PoiService, store: Store, mapServiceMock: MapService) => {
            store.reset({
                configuration: {
                    language: "he"
                }
            });
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "LineString",
                        coordinates: [[0, 0], [1, 1]]
                    },
                    properties: {
                        poiId: "42",
                        poiCategory: "Hiking",
                        poiIconColor: "black",
                        poiIcon: "icon-hike",
                        poiLength: 10000,
                        poiDifficulty: "Hard",
                        name: "line",
                        "name:he": "line"
                    }
                }
            ] as unknown as GeoJSONFeature[];
            expect((await poiService.getPublicRoutes({ categories: ["Hiking"], lengthRange: [0, 50], difficulty: ["Hard", "Easy"], userId: "" }, poiService.getPoisFromTiles(["points"]))).features.length).toBe(1);
        }
    ));

    it("Should get public routes for a matching user id", inject([PoiService, Store, MapService],
        async (poiService: PoiService, store: Store, mapServiceMock: MapService) => {
            store.reset({
                configuration: {
                    language: "he"
                }
            });
            mapServiceMock.getFeaturesFromTiles = () => [
                {
                    id: "11",
                    geometry: {
                        type: "LineString",
                        coordinates: [[0, 0], [1, 1]]
                    },
                    properties: {
                        poiId: "42",
                        poiCategory: "Hiking",
                        poiIconColor: "black",
                        poiIcon: "icon-hike",
                        poiLength: 10000,
                        poiDifficulty: "Hard",
                        poiUserId: "42",
                        name: "line",
                        "name:he": "line"
                    }
                }
            ] as unknown as GeoJSONFeature[];
            expect((await poiService.getPublicRoutes({ categories: ["Hiking"], lengthRange: [0, 50], difficulty: ["Hard", "Easy"], userId: "42" }, poiService.getPoisFromTiles(["points"]))).features.length).toBe(1);
        }
    ));

    it("Should filter route lines on the map by category, difficulty and minimal length", inject([PoiService, Store],
        (poiService: PoiService, store: Store) => {
            store.reset({ configuration: { units: "metric" } });
            const expression = poiService.getPublicRoutesFilterExpression(
                { categories: ["Hiking"], lengthRange: [2, 50], difficulty: ["Easy"], userId: "" });
            const filter = featureFilter(expression, "test").filter;
            expect(filter({ zoom: 0 }, { type: "LineString", properties: { poiCategory: "Hiking", poiDifficulty: "Easy", poiLength: 3000 } })).toBe(true);
            expect(filter({ zoom: 0 }, { type: "LineString", properties: { poiCategory: "Hiking", poiDifficulty: "Easy" } })).toBe(true);
            expect(filter({ zoom: 0 }, { type: "LineString", properties: { poiCategory: "Bicycle", poiDifficulty: "Easy", poiLength: 3000 } })).toBe(false);
            expect(filter({ zoom: 0 }, { type: "LineString", properties: { poiCategory: "Hiking", poiDifficulty: "Hard", poiLength: 3000 } })).toBe(false);
            expect(filter({ zoom: 0 }, { type: "LineString", properties: { poiCategory: "Hiking", poiLength: 3000 } })).toBe(false);
            expect(filter({ zoom: 0 }, { type: "LineString", properties: { poiCategory: "Hiking", poiDifficulty: "Easy", poiLength: 1000 } })).toBe(false);
        }
    ));

    it("Should filter route lines on the map by maximal length in miles and by user", inject([PoiService, Store],
        (poiService: PoiService, store: Store) => {
            store.reset({ configuration: { units: "imperial" } });
            const expression = poiService.getPublicRoutesFilterExpression(
                { categories: ["Hiking"], lengthRange: [0, 10], difficulty: ["Easy"], userId: "42" });
            const filter = featureFilter(expression, "test").filter;
            // 10 miles are 16093.44 meters
            expect(filter({ zoom: 0 }, { type: "LineString", properties: { poiCategory: "Hiking", poiDifficulty: "Easy", poiLength: 16000, poiUserId: "42" } })).toBe(true);
            expect(filter({ zoom: 0 }, { type: "LineString", properties: { poiCategory: "Hiking", poiDifficulty: "Easy", poiLength: 16200, poiUserId: "42" } })).toBe(false);
            expect(filter({ zoom: 0 }, { type: "LineString", properties: { poiCategory: "Hiking", poiDifficulty: "Easy", poiLength: 16000, poiUserId: "7" } })).toBe(false);
        }
    ));

    it("Should clear offline queue if feature is not in database", inject([PoiService, Store, DatabaseService],
        async (poiService: PoiService, store: Store, databaseService: DatabaseService) => {
            store.reset({
                userState: { userInfo: null },
                layersState: {},
                configuration: {},
                offlineState: {
                    uploadPoiQueue: ["1"]
                }
            });

            databaseService.getPoiFromUploadQueue = () => Promise.resolve(null);
            const promise = poiService.initialize();

            await vi.waitFor(() => expect(store.selectSnapshot((state: ApplicationState) => state.offlineState).uploadPoiQueue.length).toBe(0));

            return promise;
        }
    ));

    it("Should clear offline queue if feature is in database and not a new feature", inject([PoiService, Store, DatabaseService, HttpTestingController],
        async (poiService: PoiService, store: Store, databaseService: DatabaseService, mockBackend: HttpTestingController) => {
            store.reset({
                userState: { userInfo: null },
                layersState: {},
                configuration: {},
                offlineState: {
                    uploadPoiQueue: ["1"]
                }
            });

            databaseService.getPoiFromUploadQueue = () => Promise.resolve({ properties: {} } as GeoJSON.Feature);
            databaseService.removePoiFromUploadQueue = () => Promise.resolve();
            const promise = poiService.initialize();

            (await vi.waitFor(() => mockBackend.expectOne((r) => r.url.startsWith(Urls.poi)))).flush({ properties: {} });

            await vi.waitFor(() => expect(store.selectSnapshot((state: ApplicationState) => state.offlineState).uploadPoiQueue.length).toBe(0));

            return promise;
        }
    ));

    it("Should keep a feature the server refused without a login and upload it after the next one", inject([PoiService, Store, DatabaseService, LoggingService, HttpTestingController],
        async (poiService: PoiService, store: Store, databaseService: DatabaseService, loggingService: LoggingService, mockBackend: HttpTestingController) => {
            const state = {
                layersState: {},
                configuration: {},
                userState: { userInfo: null as UserInfo },
                offlineState: {
                    uploadPoiQueue: ["1"]
                }
            };
            store.reset(state);
            databaseService.getPoiFromUploadQueue = () => Promise.resolve({ properties: {} } as GeoJSON.Feature);
            databaseService.removePoiFromUploadQueue = () => Promise.resolve();
            loggingService.getErrorTypeAndMessage = () => ({ type: "server", message: "", statusCode: 401 });
            const error = vi.fn();
            loggingService.error = error;
            poiService.initialize();

            (await vi.waitFor(() => mockBackend.expectOne((r) => r.url.startsWith(Urls.poi)))).flush(null, { status: 401, statusText: "Unauthorized" });
            await vi.waitFor(() => expect(error).toHaveBeenCalled());
            expect(store.selectSnapshot((s: ApplicationState) => s.offlineState).uploadPoiQueue).toEqual(["1"]);

            store.reset({ ...state, userState: { userInfo: { id: "42" } as UserInfo } });

            (await vi.waitFor(() => mockBackend.expectOne((r) => r.url.startsWith(Urls.poi)))).flush({ properties: {} });
            await vi.waitFor(() => expect(store.selectSnapshot((s: ApplicationState) => s.offlineState).uploadPoiQueue.length).toBe(0));
        }
    ));

    it("Should allow adding a point from private marker for a new point", inject([PoiService, Store], async (poiService: PoiService, store: Store) => {
        const id = uuidv4();
        const markerData = {
            description: "description",
            title: "title",
            type: "some-type",
            urls: [
                { mimeType: "image", url: "wikimedia.org/image-url", text: "text" }
            ],
            latlng: { lng: 1, lat: 2 },
            id
        };

        store.reset({
            poiState: {
                uploadMarkerData: markerData
            }
        });

        const feature = await poiService.getBasicInfo("", "new", "he");
        const data = await poiService.createEditableDataAndMerge(feature);
        expect(data.location.lat).toBe(2);
        expect(data.location.lng).toBe(1);
        expect(data.description).toBe("description");
        expect(data.title).toBe("title");
        expect(data.imagesUrls[0]).toBe("wikimedia.org/image-url");
        expect(data.icon).toBe("icon-some-type");
        expect(data.showLocationUpdate).toBeFalsy();
        expect(data.id).toBe(id);
    }));

    it("Should return null when trying to create data for non OSM points", inject([PoiService], async (poiService: PoiService) => {
        const data = await poiService.createEditableDataAndMerge({
            type: "Feature",
            geometry: {
                type: "Point",
                coordinates: [1, 2]
            },
            properties: {}
        });
        expect(data).toBeNull();
    }));

    it("Should create data for updating a point from private marker by merging it, for an existing point", inject([PoiService, Store], async (poiService: PoiService, store: Store) => {
        const markerData = {
            description: "description",
            title: "title",
            type: "some-type",
            urls: [
                { mimeType: "image", url: "wikimedia.org/image-url", text: "text" }
            ],
            latlng: { lng: 1, lat: 2 }
        };

        store.reset({
            poiState: {
                uploadMarkerData: markerData
            }
        });

        const feature: GeoJSON.Feature = {
            type: "Feature",
            geometry: {
                type: "Point",
                coordinates: [3, 4]
            },
            properties: {
                poiId: "poi-42",
                poiSource: "OSM"
            }
        };

        const data = await poiService.createEditableDataAndMerge(structuredClone(feature));
        expect(data.location.lat).toBe(2);
        expect(data.location.lng).toBe(1);
        expect(data.description).toBe("description");
        expect(data.title).toBe("title");
        expect(data.imagesUrls[0]).toBe("wikimedia.org/image-url");
        expect(data.icon).toBe("icon-some-type");
        expect(data.showLocationUpdate).toBeTruthy();
        expect(data.originalFeature).toEqual(feature);
    }));

    it("Should keep the description of an existing point when merging a private marker with no description",
        inject([PoiService, Store], async (poiService: PoiService, store: Store) => {
            store.reset({
                poiState: {
                    uploadMarkerData: {
                        description: "",
                        title: "title",
                        type: "some-type",
                        urls: [],
                        latlng: { lng: 1, lat: 2 }
                    }
                }
            });

            const feature: GeoJSON.Feature = {
                type: "Feature",
                geometry: {
                    type: "Point",
                    coordinates: [3, 4]
                },
                properties: {
                    poiId: "poi-42",
                    poiSource: "OSM",
                    "description:he": "the description of the point"
                }
            };

            const data = await poiService.createEditableDataAndMerge(feature);
            expect(data.description).toBe("the description of the point");
        }));

    it("Should not offer a description in another language for editing", inject([PoiService, Store],
        async (poiService: PoiService, store: Store) => {
            store.reset({ poiState: { uploadMarkerData: null } });
            const feature: GeoJSON.Feature = {
                type: "Feature",
                geometry: {
                    type: "Point",
                    coordinates: [3, 4]
                },
                properties: {
                    poiId: "poi-42",
                    poiSource: "OSM",
                    "description:en": "english description"
                }
            };

            const data = await poiService.createEditableDataAndMerge(feature);
            expect(data.description).toBe("");
        }));

    it("Should not offer the language-less description of an existing point for editing",
        inject([PoiService, Store], async (poiService: PoiService, store: Store) => {
            store.reset({
                poiState: {
                    uploadMarkerData: {
                        description: "",
                        title: "title",
                        type: "some-type",
                        urls: [],
                        latlng: { lng: 1, lat: 2 }
                    }
                }
            });

            const feature: GeoJSON.Feature = {
                type: "Feature",
                geometry: {
                    type: "Point",
                    coordinates: [3, 4]
                },
                properties: {
                    poiId: "poi-42",
                    poiSource: "OSM",
                    description: "the description of the point"
                }
            };

            const data = await poiService.createEditableDataAndMerge(feature);
            expect(data.description).toBe("");
        }));

    it("Should throw for invalid source", inject([PoiService], async (poiService: PoiService) => {
        const id = "42";
        const source = "source";

        await expect(poiService.getBasicInfo(id, source)).rejects.toThrow();
    }));

    it("Should get a line by id and source from Users share", inject([PoiService, ShareUrlsService],
        async (poiService: PoiService, shareUrlsService: ShareUrlsService) => {
            const id = "42";
            const source = "Users";

            shareUrlsService.getShareUrl = () =>
                Promise.resolve({
                    title: "title",
                    description: "description",
                    type: "Hiking",
                    website: "website",
                    start: {
                        lat: 1,
                        lng: 2
                    },
                    dataContainer: {
                        routes: [
                            {
                                segments: [
                                    {
                                        latlngs: [
                                            { lat: 1, lng: 2 },
                                            { lat: 3, lng: 4 }
                                        ]
                                    }
                                ],
                                markers: []
                            }
                        ]
                    }
                });

            const feature = await poiService.getBasicInfo(id, source);
            expect(feature).not.toBeNull();
            expect(feature.geometry.type).toBe("LineString");
            expect(feature.properties.website).toBeDefined();
        }
    ));

    it("Should get a multi line by id and source from Users share when there are more than one route", inject([PoiService, ShareUrlsService],
        async (poiService: PoiService, shareUrlsService: ShareUrlsService) => {
            const id = "42";
            const source = "Users";

            shareUrlsService.getShareUrl = () =>
                Promise.resolve({
                    title: "title",
                    description: "description",
                    type: "Hiking",
                    start: {
                        lat: 1,
                        lng: 2
                    },
                    dataContainer: {
                        routes: [
                            {
                                segments: [
                                    {
                                        latlngs: [
                                            { lat: 1, lng: 2 },
                                            { lat: 3, lng: 4 }
                                        ]
                                    }
                                ],
                                markers: []
                            },
                            {
                                segments: [
                                    {
                                        latlngs: [
                                            { lat: 5, lng: 6 },
                                            { lat: 7, lng: 8 }
                                        ]
                                    }
                                ],
                                markers: []
                            }
                        ]
                    }
                });

            const feature = await poiService.getBasicInfo(id, source);
            expect(feature).not.toBeNull();
            expect(feature.geometry.type).toBe("MultiLineString");
        }
    ));

    it("Should get a point by id and source from OSM with iNature and Wikidata", inject([PoiService, OverpassTurboService],
        async (poiService: PoiService, overpassTurboService: OverpassTurboService) => {
            const id = "way_42";
            const source = "OSM";

            overpassTurboService.getFeature = () =>
                Promise.resolve({
                    type: "Feature",
                    geometry: {
                        type: "LineString",
                        coordinates: [
                            [35.0415805, 32.4801317],
                            [35.0417149, 32.4801635]
                        ]
                    },
                    properties: {
                        wikidata: "Q42",
                        "mtb:name": "mtb:name",
                        highway: "path",
                        "ref:IL:inature": "42",
                        bicycle: "designated"
                    }
                } as GeoJSON.Feature);

            overpassTurboService.getLongWay = () =>
                Promise.resolve({
                    type: "Feature",
                    geometry: {
                        type: "LineString",
                        coordinates: [
                            [35.0415805, 32.4801317],
                            [35.0417149, 32.4801635],
                            [35.0417149, 32.4801635]
                        ]
                    },
                    properties: {}
                } as GeoJSON.Feature);

            const res = await poiService.getBasicInfo(id, source, "he");
            await poiService.updateExtendedInfo(res, "he");
            expect(res.properties.poiIcon).toBe("icon-bike");
            expect((res.geometry as GeoJSON.LineString).coordinates.length).toBe(3);
        }
    ));

    it("Should add the Jeepolog thread as a website of a feature with a Jeepolog reference", inject([PoiService, OverpassTurboService],
        async (poiService: PoiService, overpassTurboService: OverpassTurboService) => {
            overpassTurboService.getFeature = () =>
                Promise.resolve({
                    type: "Feature",
                    geometry: { type: "Point", coordinates: [35.0415805, 32.4801317] },
                    properties: {
                        name: "מעלה עשוש",
                        "ref:IL:jeepolog": "116778"
                    }
                } as GeoJSON.Feature);

            const res = await poiService.getBasicInfo("node_42", "OSM", "he");
            await poiService.updateExtendedInfo(res, "he");
            await poiService.updateExtendedInfo(res, "he");

            expect(GeoJSONUtils.getUrls(res)).toEqual(["https://www.jeepolog.com/forums/showthread.php/116778"]);
        }
    ));

    it("Should get a place point by id and source from OSM with overpass extra data", inject([PoiService, OverpassTurboService],
        async (poiService: PoiService, overpassTurboService: OverpassTurboService) => {
            const id = "node_42";
            const source = "OSM";

            overpassTurboService.getFeature = () =>
                Promise.resolve({
                    type: "Feature",
                    geometry: {
                        type: "Point",
                        coordinates: [35.0415805, 32.4801317]
                    },
                    properties: {
                        place: "village"
                    }
                } as GeoJSON.Feature);
            overpassTurboService.getPlaceGeometry = () =>
                Promise.resolve({
                    type: "Feature",
                    geometry: {
                        type: "LineString",
                        coordinates: [
                            [35.0415805, 32.4801317],
                            [35.0417149, 32.4801635]
                        ]
                    }
                } as GeoJSON.Feature);
            const res = await poiService.getBasicInfo(id, source, "he");
            await poiService.updateExtendedInfo(res, "he");
            expect(res.properties.poiIcon).toBe("icon-home");
            expect(res.geometry.type).toBe("LineString");
        }
    ));

    it("Should get a point by id and source from the tiles in case the server is not available", inject([PoiService, MapService, OverpassTurboService],
        async (poiService: PoiService, mapServiceMock: MapService, overpassTurboService: OverpassTurboService) => {
            const id = "node_42";
            const source = "OSM";
            overpassTurboService.getFeature = () => Promise.reject();
            const spy = vi
                .spyOn(mapServiceMock, "getFeaturesFromTiles")
                .mockReturnValue([
                    {
                        id: "421",
                        properties: {},
                        geometry: { type: "Point", coordinates: [0, 0] }
                    } as unknown as GeoJSONFeature
                ]);

            const promise = poiService.getBasicInfo(id, source);

            const res = await promise;
            expect(res).not.toBeNull();
            expect(spy).toHaveBeenCalled();
        }
    ));

    it("Should not fail on map not initialized when trying to get a point by id and source from the tiles in case the server is not available", inject([PoiService, MapService, OverpassTurboService],
        async (poiService: PoiService, overpassTurboService: OverpassTurboService) => {
            const id = "node_42";
            const source = "OSM";
            overpassTurboService.getFeature = () => Promise.reject();

            const promise = poiService.getBasicInfo(id, source);


            await expect(promise).rejects.toThrow(
                /Failed to load POI .* from offline or in-memory tiles after .*/
            );
        }
    ));

    it("Should throw when trying to get a point by id and source and it is not available in the server and in the tiles", inject([PoiService, MapService, OverpassTurboService],
        async (poiService: PoiService, mapServiceMock: MapService, overpassTurboService: OverpassTurboService) => {
            const id = "42";
            const source = "OSM";

            const spy = vi
                .spyOn(mapServiceMock, "getFeaturesFromTiles")
                .mockReturnValue([]);
            overpassTurboService.getFeature = () => Promise.reject();

            const promise = poiService.getBasicInfo(id, source);

            await expect(promise).rejects.toThrow();
            expect(spy).toHaveBeenCalled();
        }
    ));

    it("Should get a point by id and source from the cache after the first load", inject([PoiService, OverpassTurboService],
        async (poiService: PoiService, overpassTurboService: OverpassTurboService) => {
            const id = "42";
            const source = "OSM";
            overpassTurboService.getFeature = () => Promise.resolve({
                type: "Feature",
                geometry: { type: "Point", coordinates: [0, 0] },
                properties: { poiId: id, source }
            } as GeoJSON.Feature);

            const promise = poiService.getBasicInfo(id, source);

            const res = await promise;
            expect(res).not.toBeNull();
            const res2 = await poiService.getBasicInfo(id, source);
            expect(res2).not.toBeNull();
        }
    ));

    it("Should get coordinates basic info", inject([PoiService],
        async (service: PoiService) => {
            const coordinatesFeature = await service.getBasicInfo("1_2", RouteStrings.COORDINATES, "he");

            expect(coordinatesFeature.geometry.type).toBe("Point");
            expect((coordinatesFeature.geometry as GeoJSON.Point).coordinates).toEqual([2, 1]);
        }
    ));

    it("Should create simple point", inject([PoiService, Store],
        async (poiService: PoiService, store: Store) => {
            const spy = vi.fn();
            store.dispatch = spy;
            await poiService.addSimplePoint({ lat: 0, lng: 0 }, "Tap", "id");

            expect(store.dispatch).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddToPoiQueueAction);
        }
    ));

    it("Should create complex point", inject([PoiService, DatabaseService, Store],
        async (poiService: PoiService, dbMock: DatabaseService, store: Store) => {
            const spy = vi.spyOn(dbMock, "addPoiToUploadQueue");
            store.dispatch = vi.fn();
            await poiService.addComplexPoi({
                id: "poiId",
                isPoint: true,
                category: "natural",
                icon: "icon-spring",
                iconColor: "#1e80e3",
                description: "description",
                imagesUrls: ["some-image-url"],
                title: "title",
                urls: ["some-url"],
                canEditTitle: true,
                originalFeature: null,
                showLocationUpdate: false,
                location: { lat: 0, lng: 0 } as LatLngAltTime
            });

            expect(store.dispatch).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.lastCall[0].properties.poiId).not.toBeNull();
            expect(vi.mocked(spy).mock.lastCall[0].properties.poiSource).toBe("OSM");
            expect(vi.mocked(spy).mock.lastCall[0].properties["description:he"]).toBe("description");
            expect(vi.mocked(spy).mock.lastCall[0].properties["name:he"]).toBe("title");
            expect(vi.mocked(spy).mock.lastCall[0].properties.website).toBe("some-url");
            expect(vi.mocked(spy).mock.lastCall[0].properties.image).toBe("some-image-url");
            expect(vi.mocked(spy).mock.lastCall[0].geometry.type).toBe("Point");
        }
    ));

    it("Should update complex point given a point with no description", inject([PoiService, DatabaseService, Store],
        async (poiService: PoiService, dbMock: DatabaseService, store: Store) => {
            store.reset({
                offlineState: {
                    uploadPoiQueue: [] as string[]
                }
            });
            store.dispatch = vi.fn();
            const spy = vi.spyOn(dbMock, "addPoiToUploadQueue");
            await poiService.updateComplexPoi(
                {
                    id: "poiId",
                    isPoint: true,
                    category: "natural",
                    icon: "icon-spring",
                    iconColor: "#1e80e3",
                    description: "description",
                    imagesUrls: ["some-new-image-url"],
                    title: "title",
                    urls: ["some-new-url"],
                    canEditTitle: true,
                    showLocationUpdate: true,
                    location: { lat: 1, lng: 2 } as LatLngAltTime,
                    originalFeature: {
                        type: "Feature",
                        properties: {
                            poiSource: "OSM",
                            poiId: "poiId",
                            identifier: "id",
                            imageUrl: "wikimedia.org/some-old-image-url",
                            website: "some-old-url"
                        },
                        geometry: {
                            type: "Point",
                            coordinates: [0, 0]
                        }
                    } as GeoJSON.Feature
                },
                true
            );

            expect(store.dispatch).toHaveBeenCalled();
            const feature = vi.mocked(spy).mock.lastCall[0];
            expect(feature.properties.poiId).not.toBeNull();
            expect(feature.properties.poiSource).toBe("OSM");
            expect(feature.properties["description:he"]).toBe("description");
            expect(GeoJSONUtils.getDescription(feature, "he")).toBe("description");
            expect(feature.properties["name:he"]).toBe("title");
            expect(GeoJSONUtils.getTitle(feature, "he")).toBe("title");
            expect(feature.properties.poiAddedUrls).toEqual(["some-new-url"]);
            expect(feature.properties.poiRemovedUrls).toEqual(["some-old-url"]);
            expect(feature.properties.poiAddedImages).toEqual(["some-new-image-url"]);
            expect(feature.properties.poiRemovedImages).toEqual(["wikimedia.org/some-old-image-url"]);
            expect(feature.properties.poiIcon).toBe("icon-spring");
            expect(feature.properties.poiGeolocation.lat).toBe(1);
            expect(feature.properties.poiGeolocation.lng).toBe(2);
            expect(GeoJSONUtils.getLocation(feature).lat).toBe(1);
            expect(GeoJSONUtils.getLocation(feature).lng).toBe(2);
            // expected to not change geometry
            expect(feature.geometry.type).toBe("Point");
            expect((feature.geometry as GeoJSON.Point).coordinates).toEqual([0, 0]);
        }
    ));

    it("Should not update complex point when there were no changes", inject([PoiService, DatabaseService, Store],
        async (poiService: PoiService, dbMock: DatabaseService, store: Store) => {
            store.reset({
                offlineState: {
                    uploadPoiQueue: [] as string[]
                }
            });
            const spy = vi.spyOn(dbMock, "addPoiToUploadQueue");
            await poiService.updateComplexPoi(
                {
                    id: "poiId",
                    isPoint: true,
                    category: "natural",
                    icon: "icon-spring",
                    iconColor: "#1e80e3",
                    description: "description",
                    imagesUrls: ["wikimedia.org/some-image-url"],
                    title: "title",
                    urls: ["some-url"],
                    canEditTitle: true,
                    showLocationUpdate: false,
                    location: { lat: 0, lng: 0 } as LatLngAltTime,
                    originalFeature: {
                        type: "Feature",
                        properties: {
                            poiSource: "OSM",
                            poiId: "poiId",
                            identifier: "id",
                            imageUrl: "wikimedia.org/some-image-url",
                            website: "some-url",
                            "description:he": "description",
                            poiCategory: "natural",
                            poiIcon: "icon-spring",
                            poiIconColor: "#1e80e3",
                            name: "title"
                        },
                        geometry: {
                            type: "Point",
                            coordinates: [0, 0]
                        }
                    } as GeoJSON.Feature
                },
                false
            );

            expect(spy).not.toHaveBeenCalled();
        }
    ));

    it("Should add properties when update point is in the queue already", inject([PoiService, DatabaseService, Store],
        async (poiService: PoiService, dbMock: DatabaseService, store: Store) => {
            const featureInQueue = {
                type: "Feature",
                properties: {
                    poiSource: "OSM",
                    poiId: "poiId",
                    identifier: "id"
                },
                geometry: {
                    type: "Point",
                    coordinates: [0, 0]
                }
            } as GeoJSON.Feature;
            GeoJSONUtils.setLocation(featureInQueue, { lat: 1, lng: 2 });
            dbMock.getPoiFromUploadQueue = () => Promise.resolve(featureInQueue);
            store.reset({
                offlineState: {
                    uploadPoiQueue: ["poiId"]
                }
            });
            store.dispatch = vi.fn();
            const spy = vi.spyOn(dbMock, "addPoiToUploadQueue");
            await poiService.updateComplexPoi(
                {
                    id: "poiId",
                    isPoint: true,
                    category: "natural",
                    icon: "icon-spring",
                    iconColor: "#1e80e3",
                    description: "description",
                    imagesUrls: ["some-image-url"],
                    title: "title",
                    urls: ["some-url"],
                    canEditTitle: true,
                    showLocationUpdate: false,
                    location: { lat: 0, lng: 0 } as LatLngAltTime,
                    originalFeature: {
                        type: "Feature",
                        properties: {
                            poiSource: "OSM",
                            poiId: "poiId",
                            identifier: "id",
                            poiIcon: "icon-spring",
                            poiIconColor: "#1e80e3"
                        },
                        geometry: {
                            type: "Point",
                            coordinates: [0, 0]
                        }
                    } as GeoJSON.Feature
                },
                false
            );

            expect(store.dispatch).toHaveBeenCalled();
            const feature = vi.mocked(spy).mock.lastCall[0];
            expect(feature.properties.poiId).not.toBeNull();
            expect(feature.properties.poiSource).toBe("OSM");
            expect(feature.properties["description:he"]).toBe("description");
            expect(GeoJSONUtils.getDescription(feature, "he")).toBe("description");
            expect(feature.properties["name:he"]).toBe("title");
            expect(GeoJSONUtils.getTitle(feature, "he")).toBe("title");
            expect(feature.properties.poiAddedUrls).toEqual(["some-url"]);
            expect(feature.properties.poiAddedImages).toEqual(["some-image-url"]);
            expect(feature.properties.poiIcon).toBeUndefined();
            expect(feature.properties.poiGeolocation.lat).toBe(1);
            expect(feature.properties.poiGeolocation.lng).toBe(2);
            expect(GeoJSONUtils.getLocation(feature).lat).toBe(1);
            expect(GeoJSONUtils.getLocation(feature).lng).toBe(2);
            // expected to not change geometry
            expect(feature.geometry.type).toBe("Point");
            expect((feature.geometry as GeoJSON.Point).coordinates).toEqual([0, 0]);
        }
    ));

    it("Should get null length in Km for point", inject([PoiService],
        (poiService: PoiService) => {
            const feature = {
                type: "Feature",
                properties: {
                    poiSource: "OSM",
                    poiId: "poiId",
                    identifier: "id",
                    image: "invalid-image-url"
                },
                geometry: {
                    type: "Point",
                    coordinates: [1, 2]
                }
            } as GeoJSON.Feature;
            const length = poiService.getLengthInMeters(feature);
            expect(length).toBeNull();
        }
    ));

    it("Should get length in Km for line", inject([PoiService],
        (poiService: PoiService) => {
            const feature = {
                type: "Feature",
                properties: {
                    poiSource: "OSM",
                    poiId: "poiId",
                    identifier: "id",
                    image: "invalid-image-url"
                },
                geometry: {
                    type: "LineString",
                    coordinates: [
                        [1, 2],
                        [3, 4]
                    ]
                }
            } as GeoJSON.Feature;
            const length = poiService.getLengthInMeters(feature);
            expect(length).toBeGreaterThan(0);
        }
    ));

    it("should get closest point from overpass", inject([PoiService, OverpassTurboService],
        async (poiService: PoiService, overpass: OverpassTurboService) => {
            overpass.getPointsInArea = () => {
                return Promise.resolve({
                    type: "FeatureCollection" as const,
                    features: [
                        {
                            type: "Feature" as const,
                            id: "node/1",
                            properties: {
                                "name:he": "name",
                                tourism: "viewpoint"
                            },
                            geometry: {
                                type: "Point",
                                coordinates: [1.5, 1.5]
                            }
                        },
                        {
                            type: "Feature" as const,
                            id: "node/2",
                            properties: {
                                "name:he": "name2",
                                natural: "cave_entrance"
                            },
                            geometry: {
                                type: "Point",
                                coordinates: [1, 1]
                            }
                        }
                    ]
                });
            };

            const data = await poiService.getClosestPoint({ lat: 0, lng: 0 }, "");

            expect(data.id).toBe("node_2");
            expect(data.type).toBe("cave");
        }
    ));

    it("should return the itm coordinates for feature", inject([PoiService],
        (poiService: PoiService) => {
            const results = poiService.getItmCoordinates({
                properties: { poiItmEast: 1, poiItmNorth: 2 }
            } as unknown as GeoJSON.Feature);
            expect(results.east).toBe(1);
            expect(results.north).toBe(2);
        }
    ));

    it("should get social links", inject([PoiService],
        (poiService: PoiService) => {
            const results = poiService.getFeatureFromCoordinatesId("1_2", "he");
            expect((results.geometry as GeoJSON.Point).coordinates).toEqual([2, 1]);
        }
    ));

    it("Should get social links", inject([PoiService],
        (poiService: PoiService) => {
            const results = poiService.getPoiSocialLinks({
                type: "Feature",
                properties: {
                    poiSource: "OSM",
                    identifier: "way_42",
                    poiGeolocation: {
                        lat: 1,
                        lng: 2
                    }
                },
                geometry: {
                    type: "Point",
                    coordinates: [0, 0]
                }
            });
            expect(results.poiLink).toBe("OSM/way_42");
            expect(results.facebook).toContain(Urls.facebook);
            expect(results.waze).toBe(Urls.waze + "1,2");
            expect(results.whatsapp).toContain("OSM");
        }
    ));

    it("should return has extra data for feature with description", inject([PoiService], (poiService: PoiService) => {
        expect(poiService.hasExtraData({ properties: { "description:he": "desc" } } as unknown as GeoJSON.Feature, "he")).toBeTruthy();
    }));

    it("should return has extra data for feature with image", inject([PoiService], (poiService: PoiService) => {
        expect(poiService.hasExtraData({ properties: { image: "File:valid-image.png" } } as unknown as GeoJSON.Feature, "he")).toBeTruthy();
    }));

    it("should return has extra data for feature with mtb:name", inject([PoiService], (poiService: PoiService) => {
        expect(poiService.hasExtraData({ properties: { "mtb:name": "mtb:name" } } as unknown as GeoJSON.Feature, "he")).toBeTruthy();
    }));
});
