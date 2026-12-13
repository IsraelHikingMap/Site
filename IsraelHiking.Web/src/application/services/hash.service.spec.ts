import { describe, beforeEach, vi, it, expect } from "vitest";
import { NavigationEnd, provideRouter, Router, UrlCreationOptions, UrlTree } from "@angular/router";
import { provideStore, Store } from "@ngxs/store";
import { TestBed, inject } from "@angular/core/testing";
import { Location } from "@angular/common";
import { Subject } from "rxjs";

import { Urls } from "../urls";
import { MapService } from "./map.service";
import { HashService, RouteStrings } from "./hash.service";
import { SidebarService } from "./sidebar.service";
import { DataContainerService } from "./data-container.service";
import { ShareUrlsService } from "./share-urls.service";
import { LayersService } from "./layers.service";
import { InMemoryReducer } from "../reducers/in-memory.reducer";
import type { LayerData } from "../models";

describe("HashService", () => {
    beforeEach(() => {
        const routerMock = {
            navigate: vi.fn(),
            events: new Subject<NavigationEnd>(),
            createUrlTree: (array: []) => array.join("/"),
            parseUrl: (url: string) => ({
                root: { children: { primary: { segments: url.split("/") } } },
                queryParams: {}
            }),
            url: ""
        };
        TestBed.configureTestingModule({
            providers: [
                provideStore([InMemoryReducer]),
                provideRouter([]),
                { provide: Router, useValue: routerMock },
                { provide: Location, useValue: { replaceState: vi.fn() } },
                { provide: MapService, useValue: {} },
                { provide: DataContainerService, useValue: {} },
                { provide: ShareUrlsService, useValue: {} },
                {
                    provide: LayersService,
                    useValue: {
                        addLayerAfterNavigation: () => { }
                    }
                },
                SidebarService,
                HashService
            ]
        });
    });

    it("Should not reset address bar if sidebar is open", inject([HashService, Router, Store, SidebarService],
        (service: HashService, routerMock: Router, store: Store, sidebar: SidebarService) => {
            const spy = vi.fn();
            routerMock.navigate = spy;
            store.reset({
                poiState: {},
                inMemoryState: {}
            });
            service.initialize();
            sidebar.show("public-poi");
            store.reset({
                poiState: {
                    selectedPointOfInterest: {}
                },
                inMemoryState: {},
                locationState: {
                    zoom: 1,
                    latitude: 2,
                    longitude: 3
                }
            });

            expect(spy).not.toHaveBeenCalled();
        }
    ));

    it("Should not reset address bar if shares are open", inject([HashService, Router, Store, MapService],
        (service: HashService, routerMock: Router, store: Store, mapService: MapService) => {
            const spy = vi.fn();
            routerMock.navigate = spy;
            (routerMock as { url: string }).url = RouteStrings.ROUTE_SHARES;
            mapService.isMoving = () => false;
            store.reset({
                poiState: {},
                inMemoryState: {}
            });
            service.initialize();
            store.reset({
                poiState: {
                    selectedPointOfInterest: {}
                },
                inMemoryState: {},
                locationState: {
                    zoom: 1,
                    latitude: 2,
                    longitude: 3
                }
            });

            expect(spy).not.toHaveBeenCalled();
        }
    ));

    it("Should not reset address bar if offline management are open", inject([HashService, Router, Store, MapService],
        (service: HashService, routerMock: Router, store: Store, mapService: MapService) => {
            const spy = vi.fn();
            routerMock.navigate = spy;
            (routerMock as { url: string }).url = RouteStrings.ROUTE_OFFLINE_MANAGEMENT;
            mapService.isMoving = () => false;
            store.reset({
                poiState: {},
                inMemoryState: {}
            });
            service.initialize();
            store.reset({
                poiState: {
                    selectedPointOfInterest: {}
                },
                inMemoryState: {},
                locationState: {
                    zoom: 1,
                    latitude: 2,
                    longitude: 3
                }
            });

            expect(spy).not.toHaveBeenCalled();
        }
    ));

    it("Should not reset address bar if public routes are open", inject([HashService, Router, Store, MapService],
        (service: HashService, routerMock: Router, store: Store, mapService: MapService) => {
            const spy = vi.fn();
            routerMock.navigate = spy;
            (routerMock as { url: string }).url = RouteStrings.ROUTE_PUBLIC_ROUTES;
            mapService.isMoving = () => false;
            store.reset({
                poiState: {},
                inMemoryState: {}
            });
            service.initialize();
            store.reset({
                poiState: {
                    selectedPointOfInterest: {}
                },
                inMemoryState: {},
                locationState: {
                    zoom: 1,
                    latitude: 2,
                    longitude: 3
                }
            });

            expect(spy).not.toHaveBeenCalled();
        }
    ));

    it("Should navigate to share url if it stored in the state", inject([HashService, Router, Store],
        (service: HashService, routerMock: Router, store: Store) => {
            const spy = vi.fn();
            routerMock.navigate = spy;
            store.reset({
                poiState: {},
                inMemoryState: {}
            });
            service.initialize();
            store.reset({
                poiState: {},
                inMemoryState: {
                    shareUrl: {}
                },
                locationState: {
                    zoom: 1,
                    latitude: 2,
                    longitude: 3
                }
            });

            expect(spy).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.calls[0][0][0]).toBe(RouteStrings.ROUTE_SHARE);
        }
    ));

    it("Should navigate to file url if it stored in the state", inject([HashService, Router, Store],
        (service: HashService, routerMock: Router, store: Store) => {
            const spy = vi.fn();
            routerMock.navigate = spy;
            store.reset({
                poiState: {},
                inMemoryState: {}
            });
            service.initialize();
            store.reset({
                poiState: {},
                inMemoryState: {
                    fileUrl: {},
                    baseLayer: "baseLayer"
                },
                locationState: {
                    zoom: 1,
                    latitude: 2,
                    longitude: 3
                }
            });
            expect(spy).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.calls[0][0][0]).toBe(RouteStrings.ROUTE_URL);
        }
    ));

    it("Should not navigate to location if the map is moving", inject([HashService, Router, Store, MapService],
        (service: HashService, routerMock: Router, store: Store, mapService: MapService) => {
            const spy = vi.fn();
            routerMock.navigate = spy;
            store.reset({
                poiState: {},
                inMemoryState: {}
            });
            service.initialize();
            mapService.isMoving = () => true;
            store.reset({
                poiState: {},
                inMemoryState: {},
                locationState: {
                    zoom: 1,
                    latitude: 2,
                    longitude: 3
                }
            });

            expect(spy).not.toHaveBeenCalled();
        }
    ));

    it("Should navigate to location if the map is not moving", inject([HashService, Router, Store, MapService],
        (service: HashService, routerMock: Router, store: Store, mapService: MapService) => {
            const spy = vi.fn();
            routerMock.navigate = spy;
            mapService.isMoving = () => false;
            store.reset({
                poiState: {},
                inMemoryState: {}
            });
            service.initialize();
            store.reset({
                poiState: {
                    selectedPointOfInterest: {}
                },
                inMemoryState: {},
                locationState: {
                    zoom: 1,
                    latitude: 2,
                    longitude: 3
                }
            });

            expect(spy).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.calls[0][0][0]).toBe(RouteStrings.ROUTE_MAP);
        }
    ));

    it("Should replace the address without navigating when already on the map", inject([HashService, Router, Store, MapService, Location],
        (service: HashService, routerMock: Router, store: Store, mapService: MapService, location: Location) => {
            const spy = vi.fn();
            routerMock.navigate = spy;
            (routerMock as { url: string }).url = RouteStrings.ROUTE_MAP + "/2.00/1.0000/1.0000";
            mapService.isMoving = () => false;
            store.reset({
                poiState: {},
                inMemoryState: {}
            });
            service.initialize();
            store.reset({
                poiState: {},
                inMemoryState: {},
                locationState: {
                    zoom: 1,
                    latitude: 2,
                    longitude: 3
                }
            });

            expect(spy).not.toHaveBeenCalled();
            expect(location.replaceState).toHaveBeenCalledWith(RouteStrings.ROUTE_MAP + "/2.00/2.0000/3.0000");
        }
    ));

    it("Should return map address", inject([HashService, Router, Store],
        (service: HashService, routerMock: Router, store: Store) => {
            routerMock.createUrlTree = (arr: []) => arr.join("/") as unknown as UrlTree;
            store.reset({
                inMemoryState: {},
                locationState: {
                    zoom: 1,
                    latitude: 2,
                    longitude: 3
                }
            });

            const href = service.href();

            expect(href).toBe(Urls.baseAddress + "map/2.00/2.000000/3.000000");
        }
    ));

    it("Should return share url", inject([HashService, Store, ShareUrlsService],
        (service: HashService, store: Store, shareUrlService: ShareUrlsService) => {
            shareUrlService.getFullUrlFromShareId = () => "share-address";
            store.reset({
                inMemoryState: {
                    shareUrl: { id: "1" }
                }
            });

            const href = service.href();

            expect(href).toBe("share-address");
        }
    ));

    it("Should return external url", inject([HashService, Router, Store],
        (service: HashService, routerMock: Router, store: Store) => {
            routerMock.createUrlTree = (array: [], options: UrlCreationOptions) => ("file-address?" + options.queryParams.baselayer) as unknown as UrlTree;
            store.reset({
                inMemoryState: {
                    fileUrl: "fileUrl"
                },
                layersState: {
                    selectedBaseLayerKey: "base-layer"
                }
            });
            const href = service.href();

            expect(href).toBe(Urls.baseAddress + "file-address?base-layer");
        }
    ));

    it("Should flyTo in case of map url", inject([Router, MapService, HashService],
        (routerMock: Router, mapService: MapService) => {
            mapService.flyTo = vi.fn();
            (routerMock as { url: string }).url = RouteStrings.ROUTE_MAP + "/2.00/2.000000/3.000000";
            (routerMock.events as Subject<NavigationEnd>).next(new NavigationEnd(1, routerMock.url, routerMock.url));

            expect(mapService.flyTo).toHaveBeenCalled();
        }
    ));

    it("Should set share in case of share url", inject([Router, DataContainerService, HashService],
        (routerMock: Router, dataContainerService: DataContainerService) => {
            dataContainerService.setShareUrlAfterNavigation = vi.fn();
            (routerMock as { url: string }).url = RouteStrings.ROUTE_SHARE + "/1234";
            (routerMock.events as Subject<NavigationEnd>).next(new NavigationEnd(1, routerMock.url, routerMock.url));

            expect(dataContainerService.setShareUrlAfterNavigation).toHaveBeenCalled();
        }
    ));

    it("Should pass the language of a share url", inject([Router, DataContainerService, HashService],
        (routerMock: Router, dataContainerService: DataContainerService) => {
            dataContainerService.setShareUrlAfterNavigation = vi.fn();
            (routerMock as { url: string }).url = RouteStrings.ROUTE_SHARE + "/1234?language=de";
            routerMock.parseUrl = () => ({
                root: { children: { primary: { segments: [{ path: RouteStrings.SHARE }, { path: "1234" }] } } },
                queryParams: { language: "de" }
            }) as unknown as UrlTree;
            (routerMock.events as Subject<NavigationEnd>).next(new NavigationEnd(1, routerMock.url, routerMock.url));

            expect(dataContainerService.setShareUrlAfterNavigation).toHaveBeenCalledWith("1234", "de");
        }
    ));

    it("Should set file in case of file url", inject([Router, DataContainerService, HashService],
        (routerMock: Router, dataContainerService: DataContainerService) => {
            dataContainerService.setFileUrlAfterNavigation = vi.fn();
            (routerMock as { url: string }).url = RouteStrings.ROUTE_URL + "/1234";
            (routerMock.events as Subject<NavigationEnd>).next(new NavigationEnd(1, routerMock.url, routerMock.url));

            expect(dataContainerService.setFileUrlAfterNavigation).toHaveBeenCalled();
        }
    ));

    it("Should open poi pane in case of poi url", inject([Router, SidebarService, HashService],
        (routerMock: Router, sidebarService: SidebarService) => {
            sidebarService.show = vi.fn();
            (routerMock as { url: string }).url = RouteStrings.ROUTE_POI + "/1234";
            (routerMock.events as Subject<NavigationEnd>).next(new NavigationEnd(1, routerMock.url, routerMock.url));

            expect(sidebarService.show).toHaveBeenCalled();
        }
    ));

    it("Should show layers pane in case of layers url", inject([Router, SidebarService, MapService, HashService],
        (routerMock: Router, sidebarService: SidebarService, mapService: MapService) => {
            sidebarService.show = vi.fn();
            mapService.isMoving = () => true;
            (routerMock as { url: string }).url = "/layer/1234";
            (routerMock.events as Subject<NavigationEnd>).next(new NavigationEnd(1, routerMock.url, routerMock.url));

            expect(sidebarService.show).toHaveBeenCalled();
        }
    ));

    it("Should add the layer of a layer url it created", inject([Router, LayersService, MapService, HashService],
        (routerMock: Router, layersService: LayersService, mapService: MapService, service: HashService) => {
            layersService.addLayerAfterNavigation = vi.fn();
            mapService.isMoving = () => true;
            const layerData: LayerData = {
                key: "test",
                address: "https://example.com/{z}/{x}/{y}.png?key=a b",
                opacity: 0.5,
                minZoom: 2,
                maxZoom: 3
            };
            const url = new URL(service.getFullUrlFromLayer(layerData, true));
            navigateTo(routerMock, url.pathname, Object.fromEntries(url.searchParams.entries()));

            expect(layersService.addLayerAfterNavigation).toHaveBeenCalledWith(layerData, true);
        }
    ));

    it("Should add a base layer for a layer url that is not an overlay", inject([Router, LayersService, MapService, HashService],
        (routerMock: Router, layersService: LayersService, mapService: MapService, service: HashService) => {
            layersService.addLayerAfterNavigation = vi.fn();
            mapService.isMoving = () => true;
            const url = new URL(service.getFullUrlFromLayer({ key: "test", address: "https://example.com", opacity: 1, minZoom: 1, maxZoom: 2 }, false));
            navigateTo(routerMock, url.pathname, Object.fromEntries(url.searchParams.entries()));

            expect(vi.mocked(layersService.addLayerAfterNavigation).mock.calls[0][1]).toBe(false);
        }
    ));

    it("Should add the route of a route url", inject([Router, DataContainerService, MapService, HashService],
        (routerMock: Router, dataContainerService: DataContainerService, mapService: MapService) => {
            dataContainerService.addRouteAfterNavigation = vi.fn();
            mapService.isMoving = () => true;
            navigateTo(routerMock, "/route", { points: "31.1,35.1; 31.2,35.2", type: "bike", name: "AI route" });

            expect(dataContainerService.addRouteAfterNavigation).toHaveBeenCalledWith(
                [{ lat: 31.1, lng: 35.1 }, { lat: 31.2, lng: 35.2 }], "Bike", "AI route");
        }
    ));

    it("Should add a route url that names no routing type nor name", inject([Router, DataContainerService, MapService, HashService],
        (routerMock: Router, dataContainerService: DataContainerService, mapService: MapService) => {
            dataContainerService.addRouteAfterNavigation = vi.fn();
            mapService.isMoving = () => true;
            navigateTo(routerMock, "/route", { points: "31.1,35.1;31.2,35.2", type: "plane" });

            expect(dataContainerService.addRouteAfterNavigation).toHaveBeenCalledWith(
                [{ lat: 31.1, lng: 35.1 }, { lat: 31.2, lng: 35.2 }], null, null);
        }
    ));

    it("Should pass no points for a route url with an invalid point", inject([Router, DataContainerService, MapService, HashService],
        (routerMock: Router, dataContainerService: DataContainerService, mapService: MapService) => {
            dataContainerService.addRouteAfterNavigation = vi.fn();
            mapService.isMoving = () => true;
            navigateTo(routerMock, "/route", { points: "31.1,35.1;91,35.2;31.3" });

            expect(dataContainerService.addRouteAfterNavigation).toHaveBeenCalledWith([], null, null);
        }
    ));

    it("Should hide sidebar in case of root url",inject([HashService, Router, SidebarService],
        (service: HashService, routerMock: Router, sidebarService: SidebarService) => {
            sidebarService.hide = vi.fn();
            (routerMock as { url: string }).url = "/";
            (routerMock.events as Subject<NavigationEnd>).next(new NavigationEnd(1, routerMock.url, routerMock.url));

            expect(sidebarService.hide).toHaveBeenCalled();
        }
    ));

    it("Should return full URL from LatLng", inject([HashService], (service: HashService) => {
        const latlng = { lat: 1, lng: 2, alt: 0 };
        const fullUrl = service.getFullUrlFromLatLng(latlng);

        expect(fullUrl).toContain(RouteStrings.POI);
        expect(fullUrl).toContain(RouteStrings.COORDINATES);
    }));
});

/** Fires the navigation to a url with the given query params, which the router mock does not parse itself. */
function navigateTo(routerMock: Router, path: string, queryParams: Record<string, string>) {
    const url = path + "?" + new URLSearchParams(queryParams).toString();
    (routerMock as { url: string }).url = url;
    routerMock.parseUrl = () => ({ root: { children: {} }, queryParams }) as unknown as UrlTree;
    (routerMock.events as Subject<NavigationEnd>).next(new NavigationEnd(1, url, url));
}
