import { describe, beforeEach, vi, it, expect, type Mock } from "vitest";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { inject, TestBed } from "@angular/core/testing";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { provideStore, Store } from "@ngxs/store";

import { Urls } from "../urls";
import { ResourcesService } from "./resources.service";
import { LoggingService } from "./logging.service";
import { LayersService } from "./layers.service";
import { SetUserInfoAction, UserInfoReducer } from "../reducers/user.reducer";
import { OfflineReducer } from "../reducers/offline.reducer";
import { AddBaseLayerAction, AddOverlayAction, LayersReducer, RemoveBaseLayerAction, RemoveOverlayAction, SelectBaseLayerAction, SetOverlaysVisibilityAction, UpdateBaseLayerAction, UpdateOverlayAction } from "../reducers/layers.reducer";
import { DEFAULT_BASE_LAYERS, SATELLITE_MAP } from "../reducers/initial-state";
import type { EditableLayer, LayerData } from "../models";

describe("LayersService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideStore([LayersReducer, UserInfoReducer, OfflineReducer]),
                LayersService,
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting(),
                {
                    provide: LoggingService,
                    useValue: {
                        info: vi.fn().mockName("LoggingService.info"),
                        warning: vi.fn().mockName("LoggingService.warning")
                    }
                },
                {
                    provide: ResourcesService,
                    useValue: {
                        getCurrentLanguageCodeSimplified: vi
                            .fn()
                            .mockName("ResourcesService.getCurrentLanguageCodeSimplified")
                    }
                }
            ]
        });
    });

    it("should sync user layers when user logs off", inject([LayersService, Store, HttpTestingController], async (service: LayersService, store: Store, backend: HttpTestingController) => {
        vi.spyOn(store, "dispatch");

        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                overlays: [],
                baseLayers: []
            },
            userState: {
                userInfo: null
            }
        });
        backend.expectNone(_ => true);
        expect(true).toBeTruthy();
    }));

    it("should sync user layers when user logs in with no data", inject([LayersService, Store, HttpTestingController], async (service: LayersService, store: Store, backend: HttpTestingController) => {
        vi.spyOn(store, "dispatch");

        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                overlays: [],
                baseLayers: []
            },
            userState: {
                userInfo: {}
            }
        });

        backend.expectOne(u => u.url.startsWith(Urls.userLayers)).flush(null);

        expect(true).toBeTruthy();
    }));

    it("should sync user layers when user logs in with data that needs addition, update and removal", inject([LayersService, Store, HttpTestingController], async (service: LayersService, store: Store, backend: HttpTestingController) => {
        const spy = vi.spyOn(store, "dispatch");

        store.reset({
            offlineState: {
                isSubscribed: false
            },
            userState: {
                userInfo: null
            },
            layersState: {
                baseLayers: [
                    { key: "layer1", isEditable: true } as EditableLayer,
                    { key: "layer2", address: "https://layer2" } as EditableLayer
                ],
                overlays: [
                    { key: "overlay1", isEditable: true } as EditableLayer,
                    { key: "overlay2", address: "https://overlay2" } as EditableLayer
                ],
                visibleOverlays: [],
                hiddenBaseLayers: [],
                hiddenOverlays: []
            }
        });

        store.dispatch(new SetUserInfoAction({ id: "1", displayName: "test", imageUrl: "https://test.com", changeSets: 0 }));

        backend.expectOne(u => u.url.startsWith(Urls.userLayers)).flush([
            { key: "layer2", address: "https://layer2-new", isOverlay: false },
            { key: "layer3", address: "https://layer3", isOverlay: false },
            { key: "overlay2", address: "https://overlay2-new", isOverlay: true },
            { key: "overlay3", address: "https://overlay3", isOverlay: true }
        ]);

        await vi.waitFor(() => expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(SetUserInfoAction));
        expect(vi.mocked(spy).mock.calls[1][0]).toBeInstanceOf(UpdateBaseLayerAction);
        expect(vi.mocked(spy).mock.calls[2][0]).toBeInstanceOf(AddBaseLayerAction);
        expect(vi.mocked(spy).mock.calls[3][0]).toBeInstanceOf(UpdateOverlayAction);
        expect(vi.mocked(spy).mock.calls[4][0]).toBeInstanceOf(AddOverlayAction);
        expect(vi.mocked(spy).mock.calls[5][0]).toBeInstanceOf(SetOverlaysVisibilityAction);
        expect(vi.mocked(spy).mock.calls[6][0]).toBeInstanceOf(RemoveOverlayAction);
        expect(vi.mocked(spy).mock.calls[7][0]).toBeInstanceOf(RemoveBaseLayerAction);
    }));

    it("should not offer the subscribed base layers to a user that is not subscribed", inject([LayersService, Store], (service: LayersService, store: Store) => {
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                baseLayers: [],
                selectedBaseLayerKey: DEFAULT_BASE_LAYERS[0].key,
                overlays: []
            },
            userState: {
                userInfo: null
            }
        });

        expect(service.defaultBaseLayers().find(l => l.key === SATELLITE_MAP)).toBeUndefined();
        expect(service.lockedBaseLayers().find(l => l.key === SATELLITE_MAP)).toBeDefined();
    }));

    it("should offer the subscribed base layers to a subscribed user", inject([LayersService, Store], (service: LayersService, store: Store) => {
        store.reset({
            offlineState: {
                isSubscribed: true
            },
            layersState: {
                baseLayers: [],
                selectedBaseLayerKey: DEFAULT_BASE_LAYERS[0].key,
                overlays: []
            },
            userState: {
                userInfo: null
            }
        });

        expect(service.defaultBaseLayers().find(l => l.key === SATELLITE_MAP)).toBeDefined();
        expect(service.lockedBaseLayers()).toEqual([]);
    }));

    it("should fall back to the first base layer when a subscribed base layer is selected without a subscription", inject([LayersService, Store], (service: LayersService, store: Store) => {
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                baseLayers: [],
                selectedBaseLayerKey: SATELLITE_MAP,
                overlays: []
            },
            userState: {
                userInfo: null
            }
        });

        expect(service.selectedBaseLayer().key).toBe(DEFAULT_BASE_LAYERS[0].key);
    }));

    it("should check if base layer is selected", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const layer: EditableLayer = { key: "layer1" } as EditableLayer;
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                selectedBaseLayerKey: layer.key,
                overlays: [],
                baseLayers: []
            },
            userState: {
                userInfo: null
            }
        });
        expect(service.isBaseLayerSelected(layer)).toBeTruthy();
    }));

    it("should get selected base layer", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const layer1: EditableLayer = { key: "layer1" } as EditableLayer;
        const layer2: EditableLayer = { key: "layer2" } as EditableLayer;
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                baseLayers: [layer1, layer2],
                selectedBaseLayerKey: layer2.key,
                overlays: []
            },
            userState: {
                userInfo: null
            }
        });

        expect(service.selectedBaseLayer()).toEqual(layer2);
    }));

    it("should return first base layer when selected layer not found", inject([LayersService, Store], (service: LayersService, store: Store) => {
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                baseLayers: [],
                selectedBaseLayerKey: "nonexistent",
                overlays: []
            },
            userState: {
                userInfo: null
            }
        });

        expect(service.selectedBaseLayer()).toEqual(DEFAULT_BASE_LAYERS[0]);
    }));

    it("should return the base layer address when it contains '{x}'", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const baseLayer: EditableLayer = {
            key: "layer",
            address: "https://tiles.server/{z}/{x}/{y}.png"
        } as EditableLayer;

        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                baseLayers: [baseLayer],
                selectedBaseLayerKey: baseLayer.key,
                overlays: []
            },
            userState: {
                userInfo: null
            }
        });

        const address = service.getSelectedBaseLayerAddressForOSM();

        expect(address).toEqual(baseLayer.address);
    }));

    it("should return default Hebrew tiles when base layer has no address", inject([LayersService, Store, ResourcesService],
        (service: LayersService, store: Store, resourcesService: ResourcesService) => {
            const baseLayer: EditableLayer = {
                key: "layer",
                address: ""
            } as EditableLayer;

            store.reset({
                offlineState: {
                    isSubscribed: false
                },
                layersState: {
                    baseLayers: [baseLayer],
                    selectedBaseLayerKey: baseLayer.key,
                    overlays: []
                },
                userState: {
                    userInfo: null
                }
            });

            (resourcesService.getCurrentLanguageCodeSimplified as Mock).mockReturnValue("he");
            const address = service.getSelectedBaseLayerAddressForOSM();
            expect(address).toEqual(`${Urls.baseTilesAddress}/Hebrew/Tiles/{z}/{x}/{y}.png`);
        }
    ));

    it("should return English tiles when language is not Hebrew", inject([LayersService, Store, ResourcesService],
        (service: LayersService, store: Store, resourcesService: ResourcesService) => {
            const baseLayer: EditableLayer = {
                key: "layer",
                address: "someAddress"
            } as EditableLayer;

            store.reset({
                offlineState: {
                    isSubscribed: false
                },
                layersState: {
                    baseLayers: [baseLayer],
                    selectedBaseLayerKey: baseLayer.key,
                    overlays: []
                },
                userState: {
                    userInfo: null
                }
            });

            (resourcesService.getCurrentLanguageCodeSimplified as Mock).mockReturnValue("en");
            const address = service.getSelectedBaseLayerAddressForOSM();
            expect(address).toEqual(`${Urls.baseTilesAddress}/English/Tiles/{z}/{x}/{y}.png`);
        }
    ));

    it("should return MTB tiles for ilMTB style", inject([LayersService, Store, ResourcesService],
        (service: LayersService, store: Store, resourcesService: ResourcesService) => {
            const baseLayer: EditableLayer = {
                key: "layer",
                address: "https://tiles.server/styles/ilMTB.json"
            } as EditableLayer;

            store.reset({
                offlineState: {
                    isSubscribed: false
                },
                layersState: {
                    baseLayers: [baseLayer],
                    selectedBaseLayerKey: baseLayer.key,
                    overlays: []
                },
                userState: {
                    userInfo: null
                }
            });

            (resourcesService.getCurrentLanguageCodeSimplified as Mock).mockReturnValue("he");
            const address = service.getSelectedBaseLayerAddressForOSM();
            expect(address).toEqual(`${Urls.baseTilesAddress}/Hebrew/mtbTiles/{z}/{x}/{y}.png`);
        }
    ));

    it("should check if name is available", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const layer1: EditableLayer = { key: "layer1" } as EditableLayer;
        const layer2: EditableLayer = { key: "layer2" } as EditableLayer;
        const overlay1: EditableLayer = { key: "overlay1" } as EditableLayer;
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                baseLayers: [layer1, layer2],
                overlays: [overlay1],
                visibleOverlays: [overlay1.key]
            },
            userState: {
                userInfo: null
            }
        });

        // Different name that doesn't exist is available
        expect(service.isNameAvailable("layer1", "newLayer", false)).toBeTruthy();
        // Name that already exists is not available
        expect(service.isNameAvailable("layer1", "layer2", false)).toBeFalsy();
        // For overlays
        expect(service.isNameAvailable("overlay2", "overlay1", true)).toBeFalsy();
    }));

    it("should select base layer", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const spy = vi.spyOn(store, "dispatch");
        service.selectBaseLayer("newLayer");

        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(SelectBaseLayerAction);
    }));

    it("should toggle overlay", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const spy = vi.spyOn(store, "dispatch");
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                visibleOverlays: [],
                baseLayers: [],
                overlays: []
            },
            userState: {
                userInfo: null
            }
        });
        const overlay: EditableLayer = { key: "overlay1" } as EditableLayer;

        service.toggleOverlay(overlay);

        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(SetOverlaysVisibilityAction);
    }));

    it("should check if all overlays are hidden", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const overlay1: EditableLayer = { key: "overlay1" } as EditableLayer;
        const overlay2: EditableLayer = { key: "overlay2" } as EditableLayer;
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                overlays: [overlay1, overlay2],
                visibleOverlays: [],
                baseLayers: []
            },
            userState: {
                userInfo: null
            }
        });

        expect(service.isAllOverlaysHidden()).toBeTruthy();
        service.toggleOverlay(overlay1);
        expect(service.isAllOverlaysHidden()).toBeFalsy();
        expect(service.isOverlayVisible(overlay1)).toBeTruthy();
        expect(service.isOverlayVisible(overlay2)).toBeFalsy();
    }));

    it("should hide all overlays", inject([LayersService, Store], (service: LayersService, store: Store) => {
        vi.spyOn(store, "dispatch");
        const overlay1: EditableLayer = { key: "overlay1" } as EditableLayer;
        const overlay2: EditableLayer = { key: "overlay2" } as EditableLayer;
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                overlays: [overlay1, overlay2],
                visibleOverlays: [overlay1.key, overlay2.key],
                baseLayers: []
            },
            userState: {
                userInfo: null
            }
        });

        service.hideAllOverlays();

        expect(service.isAllOverlaysHidden()).toBeTruthy();
    }));

    it("should get data container with selected layers", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const baseLayer: EditableLayer = { key: "base" } as EditableLayer;
        const overlay1: EditableLayer = { key: "overlay1" } as EditableLayer;
        const overlay2: EditableLayer = { key: "overlay2" } as EditableLayer;
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                baseLayers: [baseLayer],
                overlays: [overlay1, overlay2],
                selectedBaseLayerKey: "base",
                visibleOverlays: [overlay1.key]
            },
            userState: {
                userInfo: null
            }
        });

        const data = service.getData();

        expect(data.baseLayer).toEqual(baseLayer);
        expect(data.overlays.length).toBe(1);
        expect(data.overlays[0]).toEqual(overlay1);
    }));

    it("should get data container without null overlays when a visible overlay key is stale", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const overlay1: EditableLayer = { key: "overlay1" } as EditableLayer;
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                baseLayers: [],
                overlays: [overlay1],
                selectedBaseLayerKey: "base",
                visibleOverlays: [overlay1.key, "removed-overlay"]
            },
            userState: {
                userInfo: null
            }
        });

        const data = service.getData();

        expect(data.overlays.length).toBe(1);
        expect(data.overlays.every(o => o != null)).toBeTruthy();
        expect(data.overlays[0]).toEqual(overlay1);
    }));

    it("should add base layer for non logged-in user", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const spy = vi.spyOn(store, "dispatch");
        const layerData = {
            key: "newLayer",
            address: "https://test.com"
        } as LayerData;

        service.addBaseLayer(layerData);

        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddBaseLayerAction);
    }));

    it("should add base layer for logged-in user", inject([LayersService, Store, HttpTestingController], async (service: LayersService, store: Store, backend: HttpTestingController) => {
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            userState: {
                userInfo: {}
            },
            layersState: {
                baseLayers: [],
                overlays: [],
                hiddenBaseLayers: [],
                hiddenOverlays: []
            }
        });
        backend.expectOne(u => u.method == "GET" && u.url.startsWith(Urls.userLayers)).flush(null);
        const spy = vi.spyOn(store, "dispatch");
        const layerData = {
            key: "newLayer",
            address: "https://test.com"
        } as LayerData;

        service.addBaseLayer(layerData);

        backend.expectOne(u => u.method == "POST" && u.url.startsWith(Urls.userLayers)).flush({ id: "1" });

        await vi.waitFor(() => expect(vi.mocked(spy).mock.calls[2][0]).toBeInstanceOf(UpdateBaseLayerAction));
        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddBaseLayerAction);
        expect(vi.mocked(spy).mock.calls[1][0]).toBeInstanceOf(SelectBaseLayerAction);
    }));

    it("should not add base layer if it already exists", inject([LayersService, Store], (service: LayersService, store: Store) => {
        vi.spyOn(store, "dispatch");
        const existingLayer = { key: "existingLayer" } as EditableLayer;
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                baseLayers: [existingLayer],
                overlays: []
            },
            userState: {
                userInfo: null
            }
        });

        service.addBaseLayer({ key: "existingLayer" } as LayerData);

        expect(store.dispatch).not.toHaveBeenCalled();
    }));

    it("should add overlay for non logged-in user", inject([LayersService, Store], (service: LayersService, store: Store) => {
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                overlays: [],
                visibleOverlays: [],
                baseLayers: []
            },
            userState: {
                userInfo: null
            }
        });
        const spy = vi.spyOn(store, "dispatch");
        const overlayData = {
            key: "newOverlay",
            address: "https://test.com"
        } as LayerData;

        service.addOverlay(overlayData);

        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddOverlayAction);
    }));

    it("should add overlay for non logged-in user", inject([LayersService, Store, HttpTestingController], async (service: LayersService, store: Store, backend: HttpTestingController) => {
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            userState: {
                userInfo: {}
            },
            layersState: {
                overlays: [],
                visibleOverlays: [],
                baseLayers: [],
                hiddenBaseLayers: [],
                hiddenOverlays: []
            }
        });
        backend.expectOne(u => u.method == "GET" && u.url.startsWith(Urls.userLayers)).flush(null);
        const spy = vi.spyOn(store, "dispatch");
        const overlayData = {
            key: "newOverlay",
            address: "https://test.com"
        } as LayerData;

        service.addOverlay(overlayData);

        backend.expectOne(u => u.method == "POST" && u.url.startsWith(Urls.userLayers)).flush({ id: "1" });

        await vi.waitFor(() => expect(vi.mocked(spy).mock.calls[2][0]).toBeInstanceOf(UpdateOverlayAction));
        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddOverlayAction);
        expect(vi.mocked(spy).mock.calls[1][0]).toBeInstanceOf(SetOverlaysVisibilityAction);
    }));

    it("should not add overlay if it already exists", inject([LayersService, Store], (service: LayersService, store: Store) => {
        vi.spyOn(store, "dispatch");
        const existingOverlay = { key: "existingOverlay" } as EditableLayer;
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                overlays: [existingOverlay],
                visibleOverlays: [],
                baseLayers: []
            },
            userState: {
                userInfo: null
            }
        });

        const result = service.addOverlay({
            key: existingOverlay.key
        } as LayerData);

        expect(result).toEqual(existingOverlay);
        expect(store.dispatch).not.toHaveBeenCalled();
    }));

    it("should keep the selected base layer selected when it is renamed", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const spy = vi.spyOn(store, "dispatch");
        const layer = { key: "layer1", id: "1" } as EditableLayer;
        store.reset({
            offlineState: { isSubscribed: false },
            layersState: { baseLayers: [layer], overlays: [], selectedBaseLayerKey: "layer1", hiddenBaseLayers: [], hiddenOverlays: [] },
            userState: { userInfo: null }
        });

        service.updateBaseLayer(layer, { ...layer, key: "renamed" });

        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(UpdateBaseLayerAction);
        expect(vi.mocked(spy).mock.calls[1][0]).toBeInstanceOf(SelectBaseLayerAction);
        expect((vi.mocked(spy).mock.calls[1][0] as SelectBaseLayerAction).key).toBe("renamed");
    }));

    it("should not select a base layer that is edited while another one is selected", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const spy = vi.spyOn(store, "dispatch");
        const layer = { key: "layer1", id: "1" } as EditableLayer;
        store.reset({
            offlineState: { isSubscribed: false },
            layersState: { baseLayers: [layer], overlays: [], selectedBaseLayerKey: "Hiking Map", hiddenBaseLayers: [], hiddenOverlays: [] },
            userState: { userInfo: null }
        });

        service.updateBaseLayer(layer, layer);

        expect(vi.mocked(spy).mock.calls.some(call => call[0] instanceof SelectBaseLayerAction)).toBe(false);
    }));

    it("should update overlay when user is logged in", inject([LayersService, Store, HttpTestingController], (service: LayersService, store: Store, backend: HttpTestingController) => {
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            userState: {
                userInfo: {}
            },
            layersState: {
                baseLayers: [],
                overlays: [],
                visibleOverlays: [],
                hiddenBaseLayers: [],
                hiddenOverlays: []
            }
        });
        const spy = vi.spyOn(store, "dispatch");
        const layer = { key: "layer1", id: "1" } as EditableLayer;

        service.updateOverlay(layer, layer);

        backend.expectOne(u => u.method == "PUT" && u.url.startsWith(Urls.userLayers)).flush(null);
        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(UpdateOverlayAction);
    }));

    it("should remove base layer and select first layer", inject([LayersService, Store], (service: LayersService, store: Store) => {
        const spy = vi.spyOn(store, "dispatch");
        const layer1 = { key: "layer1", id: "1" } as EditableLayer;
        const layer2 = { key: "layer2", id: "2" } as EditableLayer;
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                baseLayers: [layer1, layer2],
                selectedBaseLayerKey: layer2.key,
                overlays: [],
                hiddenBaseLayers: [],
                hiddenOverlays: []
            },
            userState: {
                userInfo: null
            }
        });

        service.removeBaseLayer(layer2);

        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(SelectBaseLayerAction);
        expect(vi.mocked(spy).mock.calls[1][0]).toBeInstanceOf(RemoveBaseLayerAction);
    }));

    it("should remove overlay for non registered user", inject([LayersService, Store], (service: LayersService, store: Store) => {
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                overlays: [],
                visibleOverlays: [],
                baseLayers: [],
                hiddenBaseLayers: [],
                hiddenOverlays: []
            },
            userState: {
                userInfo: null
            }
        });
        const spy = vi.spyOn(store, "dispatch");
        const overlay = { key: "overlay1", id: "1" } as EditableLayer;

        service.removeOverlay(overlay);

        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(RemoveOverlayAction);
    }));

    it("should add the overlay of a layer link", inject([LayersService, Store], async (service: LayersService, store: Store) => {
        const spy = vi.spyOn(store, "dispatch");
        store.reset({
            offlineState: {
                isSubscribed: false
            },
            layersState: {
                overlays: [],
                visibleOverlays: [],
                baseLayers: []
            },
            userState: {
                userInfo: null
            }
        });
        const layerData: LayerData = {
            key: "test",
            address: "https://example.com",
            opacity: 1,
            minZoom: 2,
            maxZoom: 3
        };
        await service.addLayerAfterNavigation(layerData, true);

        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddOverlayAction);
        expect((vi.mocked(spy).mock.calls[0][0] as AddOverlayAction).layerData.key).toBe(layerData.key);
        expect((vi.mocked(spy).mock.calls[0][0] as AddOverlayAction).layerData.address).toBe(layerData.address);
        expect((vi.mocked(spy).mock.calls[0][0] as AddOverlayAction).layerData.minZoom).toBe(layerData.minZoom);
        expect((vi.mocked(spy).mock.calls[0][0] as AddOverlayAction).layerData.maxZoom).toBe(layerData.maxZoom);
        expect((vi.mocked(spy).mock.calls[0][0] as AddOverlayAction).layerData.opacity).toBe(layerData.opacity);
    }));

    it("should add and select the base layer of a layer link", inject([LayersService, Store], async (service: LayersService, store: Store) => {
        const spy = vi.spyOn(store, "dispatch");
        const layerData: LayerData = {
            key: "test",
            address: "https://example.com",
            opacity: 1,
            minZoom: 2,
            maxZoom: 3
        };
        await service.addLayerAfterNavigation(layerData, false);

        expect(vi.mocked(spy).mock.calls[0][0]).toBeInstanceOf(AddBaseLayerAction);
        expect((vi.mocked(spy).mock.calls[0][0] as AddBaseLayerAction).layerData.key).toBe(layerData.key);
        expect((vi.mocked(spy).mock.calls[0][0] as AddBaseLayerAction).layerData.address).toBe(layerData.address);
        expect((vi.mocked(spy).mock.calls[0][0] as AddBaseLayerAction).layerData.minZoom).toBe(layerData.minZoom);
        expect((vi.mocked(spy).mock.calls[0][0] as AddBaseLayerAction).layerData.maxZoom).toBe(layerData.maxZoom);
        expect((vi.mocked(spy).mock.calls[0][0] as AddBaseLayerAction).layerData.opacity).toBe(layerData.opacity);
    }));
});
