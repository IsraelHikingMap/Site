import { describe, beforeEach, vi, it, expect } from "vitest";
import { inject, TestBed } from "@angular/core/testing";
import { provideStore, Store } from "@ngxs/store";
import type { Immutable } from "immer";

import { SEGMENT, SEGMENT_POINT, SelectedRouteService } from "./selected-route.service";
import { ResourcesService } from "./resources.service";
import { IConfirmOptions, ToastService } from "./toast.service";
import { SidebarService } from "./sidebar.service";
import { ShareUrlsService } from "./share-urls.service";
import { GeoJsonParser } from "./geojson.parser";
import { ElevationProvider } from "./elevation.provider";
import { RoutingProvider } from "./routing.provider";
import { RoutesFactory } from "./routes.factory";
import { SetRouteEditModeAction, SetSelectedRouteAction, RouteEditingReducer } from "../reducers/route-editing.reducer";
import { ToggleAddRecordingPoiAction } from "../reducers/recorded-route.reducer";
import { AddRouteAction, ChangeRouteVisibilityAction, BulkReplaceRoutesAction, RoutesReducer, MergeRoutesAction, SplitRouteAction, ReplaceRouteAction, UpdateSegmentsAction, DeleteSegmentAction, AddPrivatePoiAction, AddSegmentAction, UndoAction } from "../reducers/routes.reducer";
import type { ApplicationState, RouteDataWithoutState, RouteData, RouteSegmentData } from "../models";

describe("Selected Route Service", () => {
    function setupRoutes(store: Store, routes: RouteData[]) {
        store.dispatch(new BulkReplaceRoutesAction(routes));
    }

    function setupSelectedRoute(store: Store, id: string) {
        store.dispatch(new SetSelectedRouteAction(id));
    }

    function undo(store: Store, selectedRouteService: SelectedRouteService) {
        store.dispatch(new UndoAction());
        selectedRouteService.syncSelectedRouteWithHistory();
    }

    beforeEach(() => {
        const resourceService = {
            route: "route",
            split: "split"
        };
        const routingProviderMock = {
            getRoute: () => Promise.resolve([])
        };
        const toastServiceMock = {
            confirm: (options: IConfirmOptions) => options.declineAction()
        };
        TestBed.configureTestingModule({
            providers: [
                provideStore([RoutesReducer, RouteEditingReducer]),
                { provide: ResourcesService, useValue: resourceService },
                { provide: RoutingProvider, useValue: routingProviderMock },
                { provide: ToastService, useValue: toastServiceMock },
                { provide: SidebarService, useValue: { show: vi.fn() } },
                { provide: ShareUrlsService, useValue: {} },
                { provide: ElevationProvider, useValue: {} },
                GeoJsonParser,
                RoutesFactory,
                SelectedRouteService
            ]
        });
    });

    it("Should issue a toast if there are too many routes, and show the sidebar when user declines", inject([SelectedRouteService, Store, SidebarService],
        (selectedRouteService: SelectedRouteService, store: Store, sidebarService: SidebarService) => {
            setupRoutes(store, Array.from({ length: 100 }, (_, i) => ({ id: i.toString() } as unknown as RouteData)));
            selectedRouteService.initialize();
            expect(sidebarService.show).toHaveBeenCalled();
        }
    ));

    it("Should get undefined selected route when there're no routes", inject([SelectedRouteService], (selectedRouteService: SelectedRouteService) => {
        const selectedRoute = selectedRouteService.getSelectedRoute();

        expect(selectedRoute).toBeUndefined();
    }));

    it("Should continue editing when undoing points that were added before the editing was stopped and started again", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [{ id: "42", visible: true, segments: [], markers: [] } as unknown as RouteData]);
            selectedRouteService.setSelectedRoute("42", "Route");
            store.dispatch(new AddSegmentAction("42", {} as RouteSegmentData));
            store.dispatch(new AddSegmentAction("42", {} as RouteSegmentData));
            store.dispatch(new SetRouteEditModeAction("None"));
            store.dispatch(new SetRouteEditModeAction("Route"));

            undo(store, selectedRouteService);

            expect(selectedRouteService.getSelectedRoute().segments.length).toBe(1);
            expect(selectedRouteService.editMode()).toBe("Route");

            undo(store, selectedRouteService);

            expect(selectedRouteService.getSelectedRoute().segments.length).toBe(0);
            expect(selectedRouteService.editMode()).toBe("Route");
        }
    ));

    it("Should undo hiding a route", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [{ id: "42", visible: true } as unknown as RouteData]);
            store.dispatch(new ChangeRouteVisibilityAction("42", false));

            undo(store, selectedRouteService);

            expect(selectedRouteService.getRouteById("42").visible).toBeTruthy();
        }
    ));

    it("Should continue editing a visible route when undo hides the selected one", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [{ id: "1", visible: false }, { id: "2", visible: true }] as unknown as RouteData[]);
            store.dispatch(new ChangeRouteVisibilityAction("1", true));
            selectedRouteService.setSelectedRoute("1", "Route");

            undo(store, selectedRouteService);

            expect(selectedRouteService.getSelectedRoute().id).toBe("2");
            expect(selectedRouteService.editMode()).toBe("Route");
        }
    ));

    it("Should keep the edit mode in the store when undo leaves no route to edit, to allow undoing further", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [{ id: "42", visible: true } as unknown as RouteData]);
            store.dispatch(new ChangeRouteVisibilityAction("42", false));
            store.dispatch(new ChangeRouteVisibilityAction("42", true));
            selectedRouteService.setSelectedRoute("42", "Route");

            undo(store, selectedRouteService);

            expect(selectedRouteService.editMode()).toBe("None");
            expect(store.selectSnapshot((s: ApplicationState) => s.routeEditingState).editMode).toBe("Route");

            undo(store, selectedRouteService);

            expect(selectedRouteService.getSelectedRoute().id).toBe("42");
            expect(selectedRouteService.editMode()).toBe("Route");
        }
    ));

    it("Should stop editing when another route is selected", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [{ id: "1", visible: true }, { id: "2", visible: true }] as unknown as RouteData[]);
            selectedRouteService.setSelectedRoute("1", "Route");

            selectedRouteService.setSelectedRoute("2");

            expect(selectedRouteService.isEditingRoute()).toBeFalsy();
        }
    ));

    it("Should create a route when calling get or create and there are none", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, []);
            store.reset({
                ...store.snapshot(),
                routeEditingState: {
                    opacity: 1,
                    weight: 10
                }
            });
            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.getOrCreateSelectedRoute();

            expect(spy).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddRouteAction);
        }
    ));

    it("Should select the first route if selected route it null and there are routes", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [{ id: "42" } as unknown as RouteData]);
            setupSelectedRoute(store, null);

            const selectedRoute = selectedRouteService.getOrCreateSelectedRoute();

            expect(selectedRoute.id).toBe("42");
        }
    ));

    it("Should select the first route if selected route it null and change its visibility if hidden", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [{ id: "42", visible: false } as unknown as RouteData]);
            setupSelectedRoute(store, null);

            const selectedRoute = selectedRouteService.getOrCreateSelectedRoute();

            expect(selectedRoute.id).toBe("42");
            expect(selectedRoute.visible).toBeTruthy();
        }
    ));

    it("Should set selected route if there's no selected route", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupSelectedRoute(store, null);
            store.dispatch = vi.fn();

            selectedRouteService.setSelectedRoute("42");

            expect(store.dispatch).toHaveBeenCalled();
        }
    ));

    it("Should unselect selected route and selected the given route", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupSelectedRoute(store, "1");
            const spy = vi.fn();
            store.dispatch = spy;
            selectedRouteService.setSelectedRoute("42");

            expect(spy).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(SetSelectedRouteAction);
        }
    ));

    it("Should return empty routes where there are none", inject([SelectedRouteService], (selectedRouteService: SelectedRouteService) => {
        expect(selectedRouteService.areRoutesEmpty()).toBeTruthy();
    }));

    it("Should not return empty routes where there are routes", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [{ id: "42" } as unknown as RouteData]);

            expect(selectedRouteService.areRoutesEmpty()).toBeFalsy();
        }
    ));

    it("Should change edit mode when not adding recorded POI", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            store.reset({
                recordedRouteState: {
                    isAddingPoi: false
                },
                routeEditingState: {
                    selectedRouteId: null
                },
                routes: {
                    present: []
                }
            });
            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.changeEditMode("None");

            expect(spy).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(SetRouteEditModeAction);
        }
    ));

    it("Should change edit mode when adding recorded POI", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            store.reset({
                recordedRouteState: {
                    isAddingPoi: true
                },
                routeEditingState: {
                    selectedRouteId: null
                },
                routes: {
                    present: []
                }
            });
            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.changeEditMode("None");

            expect(spy).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(ToggleAddRecordingPoiAction);
            expect(vi.mocked(spy).mock.calls[1][0]).toBeInstanceOf(SetRouteEditModeAction);
        }
    ));

    it("Should create route name when there's a route with that name", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            const routeName = selectedRouteService.createRouteName();
            setupRoutes(store, [{ id: "42", name: routeName } as unknown as RouteData]);

            expect(selectedRouteService.createRouteName()).not.toBe(routeName);
            expect(selectedRouteService.isNameAvailable(routeName)).toBeFalsy();
        }
    ));

    it("Should not get closet route to selected route when there are no other routes", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const closetRoute = selectedRouteService.getClosestRouteToSelected(true);
            expect(closetRoute).toBeNull();
        }
    ));

    it("Should get closet route to selected route when there is another route", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                },
                {
                    id: "2",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                {
                                    lat: 1.00001,
                                    lng: 1.00001,
                                    timestamp: new Date().toISOString()
                                }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const closetRoute = selectedRouteService.getClosestRouteToSelected(true);
            expect(closetRoute.id).toBe("2");
        }
    ));

    it("Should get the closet route to selected route when there are multiple close by routes", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                },
                {
                    id: "2",
                    description: "",
                    markers: [],
                    name: "clost but not the closest",
                    segments: [
                        {
                            latlngs: [
                                {
                                    lat: 1.00001,
                                    lng: 1.00001,
                                    timestamp: new Date().toISOString()
                                }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                },
                {
                    id: "3",
                    description: "",
                    markers: [],
                    name: "closest",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1.00001, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const closetRoute = selectedRouteService.getClosestRouteToSelected(true);
            expect(closetRoute.id).toBe("3");
        }
    ));

    it("Should get closet route to selected route when there are other routes and it is near the end of the route", inject(
        [SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                },
                {
                    id: "2",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                },
                {
                    id: "3",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const closetRoute = selectedRouteService.getClosestRouteToSelected(false);
            expect(closetRoute.id).toBe("3");
        }
    ));

    it("Should not get closet route to GPS when there's no location", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, []);

            const closetRoute = selectedRouteService.getClosestRouteToGPS(null, null);
            expect(closetRoute).toBeNull();
        }
    ));

    it("Should not get closet route to GPS when there are no routes", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, []);

            const closetRoute = selectedRouteService.getClosestRouteToGPS({ lat: 1, lng: 1, timestamp: new Date().toISOString() }, 0);
            expect(closetRoute).toBeNull();
        }
    ));

    it("Should not get closet route to GPS when there are no visible routes", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: false
                }
            ]);

            const closetRoute = selectedRouteService.getClosestRouteToGPS({ lat: 1, lng: 1, timestamp: new Date().toISOString() }, 0);
            expect(closetRoute).toBeNull();
        }
    ));

    it("Should get closet route to GPS when there are routes", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);

            const closetRoute = selectedRouteService.getClosestRouteToGPS({ lat: 1, lng: 1, timestamp: new Date().toISOString() }, 0);
            expect(closetRoute.id).toBe("1");
        }
    ));

    it("Should not get closet route to GPS when the location is far from the route's bounds", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);

            const closetRoute = selectedRouteService.getClosestRouteToGPS({ lat: 5, lng: 5, timestamp: new Date().toISOString() }, null);
            expect(closetRoute).toBeNull();
        }
    ));

    it("Should get closet route to GPS when there are routes when heading is opposite", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 0, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            const closetRoute = selectedRouteService.getClosestRouteToGPS({ lat: 1.0001, lng: 1, timestamp: new Date().toISOString() }, 90);
            expect(closetRoute.id).toBe("1");
        }
    ));

    it("Should split a route at the middle and add 'split' to name", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 3, lng: 3 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.splitRoute(1);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(SplitRouteAction);
            const action = vi.mocked(spy).mock.calls[0][0] as SplitRouteAction;
            expect(action.routeId).toBe("1");
            expect(action.routeData.segments.length).toBe(2);
            expect(action.routeData.segments[0].latlngs[0].lat).toBe(1);
            expect(action.routeData.segments[0].latlngs[1].lat).toBe(1);
            expect(action.routeData.segments[1].latlngs[1].lat).toBe(2);
            expect(action.splitRouteData.name).toBe("name split");
            expect(action.splitRouteData.segments.length).toBe(2);
            expect(action.splitRouteData.segments[0].latlngs[0].lat).toBe(2);
            expect(action.splitRouteData.segments[0].latlngs[1].lat).toBe(2);
            expect(action.splitRouteData.segments[1].latlngs[1].lat).toBe(3);
        }
    ));

    it("Should split a route at the middle and add not split word", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name split 1",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 3, lng: 3 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.splitRoute(1);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(SplitRouteAction);
            const action = vi.mocked(spy).mock.calls[0][0] as SplitRouteAction;
            expect(action.splitRouteData.name).toBe("name split 2");
        }
    ));

    it("Should merge routes with the same direction", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                },
                {
                    id: "2",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 3, lng: 3 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.mergeRoutes(false);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(MergeRoutesAction);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments.length).toBe(3);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[0].latlngs[0].lat).toBe(1);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[2].latlngs[1].lat).toBe(3);
        }
    ));

    it("Should merge routes with the same direction when selected route is second", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                },
                {
                    id: "2",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 3, lng: 3 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "2");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.mergeRoutes(true);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(MergeRoutesAction);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments.length).toBe(3);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[0].latlngs[0].lat).toBe(1);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[2].latlngs[1].lat).toBe(3);
        }
    ));

    it("Should merge routes with opposite direction", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                },
                {
                    id: "2",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() },
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 3, lng: 3 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.mergeRoutes(false);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(MergeRoutesAction);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments.length).toBe(3);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[0].latlngs[0].lat).toBe(1);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[2].latlngs[1].lat).toBe(3);
        }
    ));

    it("Should merge routes with a gap and remove the gap", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                },
                {
                    id: "2",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                {
                                    lat: 2.0001,
                                    lng: 2.0001,
                                    timestamp: new Date().toISOString()
                                },
                                {
                                    lat: 2.0001,
                                    lng: 2.0001,
                                    timestamp: new Date().toISOString()
                                }
                            ],
                            routePoint: { lat: 2.0001, lng: 2.0001 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                {
                                    lat: 2.0001,
                                    lng: 2.0001,
                                    timestamp: new Date().toISOString()
                                },
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 3, lng: 3 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.mergeRoutes(false);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(MergeRoutesAction);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments.length).toBe(3);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[0].latlngs[0].lat).toBe(1);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[1].latlngs[1].lat).toBe(2);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[2].latlngs[0].lat).toBe(2);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[2].latlngs[1].lat).toBe(2.0001);
            expect(vi.mocked(spy).mock.calls[0][0].mergedRouteData.segments[2].latlngs[2].lat).toBe(3);
        }
    ));

    it("Should reverse an empty route", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.reverseRoute("1");

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(ReplaceRouteAction);
            const action = vi.mocked(spy).mock.calls[0][0] as ReplaceRouteAction;
            expect(action.routeId).toBe("1");
            expect(action.routeData.segments.length).toBe(0);
        }
    ));

    it("Should reverse a route", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 3, lng: 3 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.reverseRoute("1");

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(ReplaceRouteAction);
            const action = vi.mocked(spy).mock.calls[0][0] as ReplaceRouteAction;
            expect(action.routeId).toBe("1");
            expect(action.routeData.segments.length).toBe(3);
            expect(action.routeData.segments[0].latlngs[0].lat).toBe(3);
            expect(action.routeData.segments[0].latlngs[1].lng).toBe(3);
            expect(action.routeData.segments[2].latlngs[0].lat).toBe(2);
            expect(action.routeData.segments[2].latlngs[1].lng).toBe(1);
        }
    ));

    it("Should remove the first segment", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 3, lng: 3 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.removeSegment(0);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(UpdateSegmentsAction);
            const action = vi.mocked(spy).mock.calls[0][0] as UpdateSegmentsAction;
            expect(action.routeId).toBe("1");
            expect(action.indices).toEqual([0, 1]);
            expect(action.segmentsData[0].latlngs[0].lat).toBe(2);
            expect(action.segmentsData[0].latlngs[1].lng).toBe(2);
        }
    ));

    it("Should remove the last segment", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 3, lng: 3 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.removeSegment(2);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(DeleteSegmentAction);
            const action = vi.mocked(spy).mock.calls[0][0] as DeleteSegmentAction;
            expect(action.routeId).toBe("1");
            expect(action.index).toBe(2);
        }
    ));

    it("Should remove a middle segment", inject([SelectedRouteService, Store],
        async (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 1, lng: 1 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 2, lng: 2 },
                            routingType: "Hike"
                        },
                        {
                            latlngs: [
                                { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                                { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                            ],
                            routePoint: { lat: 3, lng: 3 },
                            routingType: "Hike"
                        }
                    ],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            await selectedRouteService.removeSegment(1);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(UpdateSegmentsAction);
            const action = vi.mocked(spy).mock.calls[0][0] as UpdateSegmentsAction;
            expect(action.routeId).toBe("1");
            expect(action.indices).toEqual([1, 2]);
            expect(action.segmentsData[0].routePoint.lat).toBe(3);
        }
    ));

    it("Should add external empty route should not fail", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.addRoutes([]);

            expect(spy).not.toHaveBeenCalled();
        }
    ));

    it("Should add external route with only markers to first route", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [],
                    visible: true
                }
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.addRoutes([{ segments: [], markers: [{ title: "title" }] } as RouteDataWithoutState]);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddPrivatePoiAction);
            const action = vi.mocked(spy).mock.calls[0][0] as AddPrivatePoiAction;
            expect(action.routeId).toBe("1");
            expect(action.markerData.title).toBe("title");
        }
    ));

    it("Should add external route to routes", inject([SelectedRouteService, Store],
        (selectedRouteService: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                {
                    id: "1",
                    description: "",
                    markers: [],
                    name: "name",
                    segments: [],
                    visible: true
                } as RouteData
            ]);
            setupSelectedRoute(store, "1");

            const spy = vi.fn();
            store.dispatch = spy;

            selectedRouteService.addRoutes([
                {
                    name: "name",
                    segments: [{}],
                    markers: [{ title: "title" }]
                } as RouteDataWithoutState
            ]);

            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddRouteAction);
            const action = vi.mocked(spy).mock.calls[0][0] as AddRouteAction;
            expect(action.routeData.name).toBe("name 1");
        }
    ));

    it("Should return empty features list from empty route", inject([SelectedRouteService],
        (selectedRouteService: SelectedRouteService) => {
            const route: Immutable<RouteData> = {
                id: "1",
                description: "",
                markers: [],
                name: "name",
                segments: [],
                visible: true
            };

            const features = selectedRouteService.createFeaturesForRoute(route);

            expect(features.length).toBe(0);
        }
    ));

    it("Should return features list from route", inject([SelectedRouteService],
        (selectedRouteService: SelectedRouteService) => {
            const route: Immutable<RouteData> = {
                id: "1",
                description: "",
                markers: [
                    {
                        id: "1",
                        title: "title",
                        latlng: { lat: 1, lng: 1 },
                        description: "description",
                        type: "type",
                        urls: []
                    }
                ],
                name: "name",
                segments: [
                    {
                        latlngs: [
                            { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                            { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                            { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                        ],
                        routePoint: { lat: 1, lng: 1 },
                        routingType: "Hike"
                    }
                ],
                visible: true,
                color: "#ff0000"
            };

            const features = selectedRouteService.createFeaturesForRoute(route);
            expect(features.some((f) => f.properties.id?.toString().includes("start"))).toBeTruthy();
            expect(features.some((f) => f.properties.id?.toString().includes("end"))).toBeTruthy();
            expect(features.every((f) => f.properties.id?.toString() === f.id)).toBeTruthy();
        }
    ));

    it("Should return features list from route for editing", inject([SelectedRouteService],
        (selectedRouteService: SelectedRouteService) => {
            const route: Immutable<RouteData> = {
                id: "1",
                description: "",
                markers: [
                    {
                        id: "1",
                        title: "title",
                        latlng: { lat: 1, lng: 1 },
                        description: "description",
                        type: "type",
                        urls: []
                    }
                ],
                name: "name",
                segments: [
                    {
                        latlngs: [
                            { lat: 1, lng: 1, timestamp: new Date().toISOString() },
                            { lat: 2, lng: 2, timestamp: new Date().toISOString() },
                            { lat: 3, lng: 3, timestamp: new Date().toISOString() }
                        ],
                        routePoint: { lat: 1, lng: 1 },
                        routingType: "Hike"
                    }
                ],
                visible: true,
                color: "#ff0000"
            };

            const features = selectedRouteService.createFeaturesForEditingRoute(route);
            expect(features.some((f) => f.properties.id.toString().includes(SEGMENT))).toBeTruthy();
            expect(features.some((f) => f.properties.id.toString().includes(SEGMENT_POINT))).toBeTruthy();
            expect(features.every((f) => f.properties.id.toString() === f.id)).toBeTruthy();
        }
    ));

    it("should return true if there are hidden routes in the store", inject([SelectedRouteService, Store],
        (service: SelectedRouteService, store: Store) => {
            setupRoutes(store, [
                { id: "1", visible: false } as RouteData,
                { id: "2", visible: true } as RouteData
            ]);
            expect(service.hasHiddenRoutes()).toBeTruthy();
        }
    ));

    it("should convert to route for users source", inject([SelectedRouteService, ShareUrlsService, Store],
        async (service: SelectedRouteService, shareUrlsService: ShareUrlsService, store: Store) => {
            const spy = vi.fn();
            store.dispatch = spy;
            const feature = {
                type: "Feature" as const,
                geometry: {
                    type: "LineString" as const,
                    coordinates: [
                        [1, 1],
                        [2, 2],
                        [3, 3]
                    ]
                },
                properties: {
                    identifier: "1",
                    poiSource: "Users"
                }
            };
            shareUrlsService.getShareUrl = () =>
                Promise.resolve({
                    dataContainer: {
                        routes: [
                            {
                                segments: []
                            }
                        ]
                    }
                });
            await service.convertToRoute(feature, "description");
            expect(spy).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddRouteAction);
        }
    ));

    it("should convert to route for OSM source with color", inject([SelectedRouteService, ElevationProvider, Store],
        async (service: SelectedRouteService, elevationProvider: ElevationProvider, store: Store) => {
            const spy = vi.fn();
            store.dispatch = spy;
            elevationProvider.updateHeights = () => Promise.resolve();
            const feature = {
                type: "Feature" as const,
                geometry: {
                    type: "LineString" as const,
                    coordinates: [
                        [1, 1],
                        [2, 2],
                        [3, 3]
                    ]
                },
                properties: {
                    identifier: "1",
                    poiSource: "OSM",
                    colour: "red"
                }
            };
            await service.convertToRoute(feature, "description");
            expect(spy).toHaveBeenCalled();
            expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddRouteAction);
            expect(vi.mocked(spy).mock.calls[0][0].routeData.color).toBe("red");
        }
    ));
});
