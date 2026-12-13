import { describe, beforeEach, vi, it, expect } from "vitest";
import { inject, TestBed } from "@angular/core/testing";
import { provideStore, Store } from "@ngxs/store";

import { RoutesReducer } from "../reducers/routes.reducer";
import { DataContainerService } from "./data-container.service";
import { ShareUrlsService } from "./share-urls.service";
import { LayersService } from "./layers.service";
import { FileService } from "./file.service";
import { ResourcesService } from "./resources.service";
import { ToastService } from "./toast.service";
import { SelectedRouteService } from "./selected-route.service";
import { RoutesFactory } from "./routes.factory";
import { MapService } from "./map.service";
import { RunningContextService } from "./running-context.service";
import { RoutingProvider } from "./routing.provider";
import type { DataContainer, LatLngAltTime, MarkerData, RouteData, RouteDataWithoutState, RoutingType, ShareUrl } from "../models";

describe("DataContainerService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideStore([RoutesReducer]),
                DataContainerService,
                RoutesFactory,
                {
                    provide: ShareUrlsService,
                    useValue: {
                        getSelectedShareUrl: () => { },
                        setShareUrlById: () => { },
                        setShareUrl: () => { }
                    }
                },
                {
                    provide: LayersService,
                    useValue: {
                        addExternalOverlays: vi.fn(),
                        addExternalBaseLayer: vi.fn(),
                        getData: () => ({}),
                        selectBaseLayer: () => { }
                    }
                },
                {
                    provide: FileService,
                    useValue: {
                        openFromUrl: () => { }
                    }
                },
                {
                    provide: ResourcesService,
                    useValue: {
                        setLanguage: () => { }
                    }
                },
                {
                    provide: ToastService,
                    useValue: {
                        info: () => { },
                        error: () => { },
                        warning: () => { }
                    }
                },
                {
                    provide: SelectedRouteService,
                    useValue: {
                        getSelectedRoute: () => null as RouteData,
                        addRoutes: vi.fn()
                    }
                },
                {
                    provide: MapService,
                    useValue: {
                        getMapBounds: () => ({
                            getNorthEast: () => ({ lat: 1, lng: 2 }),
                            getSouthWest: () => ({ lat: 3, lng: 4 })
                        }),
                        fitBounds: vi.fn()
                    }
                },
                { provide: RunningContextService, useValue: {} },
                {
                    provide: RoutingProvider,
                    useValue: {
                        getRoute: (start: LatLngAltTime, end: LatLngAltTime) => Promise.resolve([{ ...start, alt: 1 }, end])
                    }
                }
            ]
        });
    });

    it("should get data", inject([DataContainerService], (service: DataContainerService) => {
        const routes: RouteData[] = [
            {
                state: "Hidden",
                id: "1",
                name: "name",
                description: "description",
                markers: [],
                segments: [
                    {
                        latlngs: [],
                        routePoint: { lat: 1, lng: 2 },
                        routingType: "Hike"
                    }
                ]
            },
            {
                state: "Poi",
                id: "2",
                name: "name2",
                description: "description2",
                markers: [{} as MarkerData],
                segments: []
            }
        ];
        const dataContainer = service.getContainerForRoutes(routes);
        expect(dataContainer.routes.length).toBe(2);
    }));

    it("should return if the share URL is already selected", inject([DataContainerService, ShareUrlsService], async (service: DataContainerService, shareUrlsService: ShareUrlsService) => {
        vi.spyOn(shareUrlsService, "getSelectedShareUrl").mockReturnValue({ id: "123" } as ShareUrl);
        vi.spyOn(shareUrlsService, "setShareUrlById");

        await service.setShareUrlAfterNavigation("123");

        expect(shareUrlsService.setShareUrlById).not.toHaveBeenCalled();
    }));

    it("should set share URL and show toast message if not in iframe", inject([DataContainerService, ShareUrlsService, ToastService, RunningContextService, MapService], async (service: DataContainerService, shareUrlsService: ShareUrlsService, toastService: ToastService, runningContextService: RunningContextService, mapService: MapService) => {
        const shareUrl = {
            id: "123",
            dataContainer: {
                routes: [],
                northEast: { lat: 1, lng: 2 },
                southWest: { lat: 3, lng: 4 }
            },
            description: "desc",
            title: "title"
        } as ShareUrl;
        vi.spyOn(shareUrlsService, "getSelectedShareUrl").mockReturnValue(null);
        vi.spyOn(shareUrlsService, "setShareUrlById").mockReturnValue(Promise.resolve(shareUrl));
        vi.spyOn(toastService, "info");
        (runningContextService as { isIFrame: boolean }).isIFrame = false;
        await service.setShareUrlAfterNavigation("42");

        expect(shareUrlsService.setShareUrlById).toHaveBeenCalledWith("42");
        expect(toastService.info).toHaveBeenCalledWith("desc", "title");
        expect(mapService.fitBounds).toHaveBeenCalled();
    }));

    it("should set file url after navigation", inject([DataContainerService, FileService, ToastService, Store], async (service: DataContainerService, fileService: FileService, toastService: ToastService, store: Store) => {
        vi.spyOn(fileService, "openFromUrl").mockReturnValue(Promise.resolve({} as DataContainer));
        vi.spyOn(toastService, "warning");
        store.reset({
            inMemoryState: {}
        });
        await service.setFileUrlAfterNavigation("url", "baseLayer");

        expect(toastService.warning).toHaveBeenCalled();
    }));

    it("should not set file url after navigation if file url is already set", inject([DataContainerService, FileService, Store], async (service: DataContainerService, fileService: FileService, store: Store) => {
        vi.spyOn(fileService, "openFromUrl");
        store.reset({
            inMemoryState: {
                fileUrl: "url"
            }
        });
        await service.setFileUrlAfterNavigation("url", "baseLayer");

        expect(fileService.openFromUrl).not.toHaveBeenCalled();
    }));

    it("should set share URL and not show toast message if in iframe and select base layer", inject([DataContainerService, ShareUrlsService, ToastService, RunningContextService, LayersService], async (service: DataContainerService, shareUrlsService: ShareUrlsService, toastService: ToastService, runningContextService: RunningContextService, layerService: LayersService) => {
        (runningContextService as { isIFrame: boolean }).isIFrame = true;
        const shareUrl = {
            id: "123",
            dataContainer: { baseLayer: "baseLayer", routes: [] },
            description: "desc",
            title: "title"
        } as ShareUrl;
        vi.spyOn(shareUrlsService, "getSelectedShareUrl").mockReturnValue(null);
        vi.spyOn(shareUrlsService, "setShareUrlById").mockReturnValue(Promise.resolve(shareUrl));
        vi.spyOn(toastService, "info");
        vi.spyOn(layerService, "selectBaseLayer");

        await service.setShareUrlAfterNavigation("123");

        expect(shareUrlsService.setShareUrlById).toHaveBeenCalledWith("123");
        expect(toastService.info).not.toHaveBeenCalled();
        expect(layerService.selectBaseLayer).toHaveBeenCalled();
    }));

    it("should set the language of a share opened in an iframe", inject([DataContainerService, ShareUrlsService, ResourcesService, RunningContextService], async (service: DataContainerService, shareUrlsService: ShareUrlsService, resources: ResourcesService, runningContextService: RunningContextService) => {
        (runningContextService as { isIFrame: boolean }).isIFrame = true;
        vi.spyOn(shareUrlsService, "getSelectedShareUrl").mockReturnValue(null);
        vi.spyOn(resources, "setLanguage");

        await service.setShareUrlAfterNavigation("123", "en");

        expect(resources.setLanguage).toHaveBeenCalledWith("en-US");
    }));

    it("should not set the language of a share opened outside an iframe", inject([DataContainerService, ShareUrlsService, ResourcesService, RunningContextService], async (service: DataContainerService, shareUrlsService: ShareUrlsService, resources: ResourcesService, runningContextService: RunningContextService) => {
        (runningContextService as { isIFrame: boolean }).isIFrame = false;
        vi.spyOn(shareUrlsService, "getSelectedShareUrl").mockReturnValue(null);
        vi.spyOn(resources, "setLanguage");

        await service.setShareUrlAfterNavigation("123", "he");

        expect(resources.setLanguage).not.toHaveBeenCalled();
    }));

    it("should not set an unknown language of a share opened in an iframe", inject([DataContainerService, ShareUrlsService, ResourcesService, RunningContextService], async (service: DataContainerService, shareUrlsService: ShareUrlsService, resources: ResourcesService, runningContextService: RunningContextService) => {
        (runningContextService as { isIFrame: boolean }).isIFrame = true;
        vi.spyOn(shareUrlsService, "getSelectedShareUrl").mockReturnValue(null);
        vi.spyOn(resources, "setLanguage");

        await service.setShareUrlAfterNavigation("123", "xx");

        expect(resources.setLanguage).not.toHaveBeenCalled();
    }));

    it("should handle error and show toast error message", inject([DataContainerService, ShareUrlsService, ToastService], async (service: DataContainerService, shareUrlsService: ShareUrlsService, toastService: ToastService) => {
        vi.spyOn(shareUrlsService, "getSelectedShareUrl").mockReturnValue(null);
        vi.spyOn(shareUrlsService, "setShareUrl");
        vi.spyOn(toastService, "error");

        await service.setShareUrlAfterNavigation("123");

        expect(shareUrlsService.setShareUrl).toHaveBeenCalledWith(null);
        expect(toastService.error).toHaveBeenCalled();
    }));

    it("should check if container is empty when there are no routes", inject([DataContainerService], (service: DataContainerService) => {
        const container = {
            routes: []
        } as DataContainer;
        expect(service.isContainerEmpty(container)).toBe(true);
    }));

    it("should check if container is not empty when there are segments with latlngs", inject([DataContainerService], (service: DataContainerService) => {
        const container: DataContainer = {
            routes: [{
                markers: [],
                segments: [{
                    latlngs: [{
                        lat: 1,
                        lng: 2
                    }]
                }]
            }]
        };
        expect(service.isContainerEmpty(container)).toBe(false);
    }));

    it("should check if container is not empty when there are markers", inject([DataContainerService], (service: DataContainerService) => {
        const container = {
            routes: [{
                markers: [{} as MarkerData],
                segments: []
            }]
        } as DataContainer;
        expect(service.isContainerEmpty(container)).toBe(false);
    }));

    it("should check if container is empty when there are no segments and no markers", inject([DataContainerService], (service: DataContainerService) => {
        const container = {
            routes: [{
                markers: [],
                segments: []
            }]
        } as DataContainer;
        expect(service.isContainerEmpty(container)).toBe(true);
    }));

    it("should check if container is not empty when there are segments but no latlngs", inject([DataContainerService], (service: DataContainerService) => {
        const container = {
            routes: [{
                markers: [],
                segments: [{
                    latlngs: []
                }]
            }]
        } as DataContainer;
        expect(service.isContainerEmpty(container)).toBe(true);
    }));

    it("should add a route between the points of a route link", inject([DataContainerService, RoutingProvider, SelectedRouteService, MapService],
        async (service: DataContainerService, routingProvider: RoutingProvider, selectedRouteService: SelectedRouteService, mapService: MapService) => {
            vi.spyOn(routingProvider, "getRoute");

            await service.addRouteAfterNavigation([
                { lat: 31.1, lng: 35.1 },
                { lat: 31.2, lng: 35.2 },
                { lat: 31.3, lng: 35.3 }
            ], "Bike", "AI route");

            expect(routingProvider.getRoute).toHaveBeenCalledTimes(2);
            expect(routingProvider.getRoute).toHaveBeenCalledWith({ lat: 31.2, lng: 35.2 }, { lat: 31.3, lng: 35.3 }, "Bike");
            const route = vi.mocked(selectedRouteService.addRoutes).mock.calls[0][0][0] as RouteDataWithoutState;
            expect(route.name).toBe("AI route");
            expect(route.segments.map(segment => segment.routePoint)).toEqual([
                { lat: 31.1, lng: 35.1, alt: 1 },
                { lat: 31.2, lng: 35.2 },
                { lat: 31.3, lng: 35.3 }
            ]);
            expect(mapService.fitBounds).toHaveBeenCalled();
        }));

    it("should route a route link with the user's routing type when it names none", inject([DataContainerService, RoutingProvider, Store],
        async (service: DataContainerService, routingProvider: RoutingProvider, store: Store) => {
            vi.spyOn(routingProvider, "getRoute");
            store.reset({ routeEditingState: { routingType: "4WD" as RoutingType } });

            await service.addRouteAfterNavigation([{ lat: 31.1, lng: 35.1 }, { lat: 31.2, lng: 35.2 }], null, null);

            expect(routingProvider.getRoute).toHaveBeenCalledWith({ lat: 31.1, lng: 35.1 }, { lat: 31.2, lng: 35.2 }, "4WD");
        }));

    it("should warn and add nothing when a route link has less than two points", inject([DataContainerService, SelectedRouteService, ToastService],
        async (service: DataContainerService, selectedRouteService: SelectedRouteService, toastService: ToastService) => {
            vi.spyOn(toastService, "warning");

            await service.addRouteAfterNavigation([{ lat: 31.1, lng: 35.1 }], "Hike", null);
            await service.addRouteAfterNavigation([], "Hike", null);

            expect(toastService.warning).toHaveBeenCalledTimes(2);
            expect(selectedRouteService.addRoutes).not.toHaveBeenCalled();
        }));
});
