import { describe, beforeEach, afterEach, vi, it, expect } from "vitest";
import { inject, TestBed } from "@angular/core/testing";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { provideStore, Store } from "@ngxs/store";
import Dexie from "dexie";

import { DatabaseService } from "./database.service";
import { LoggingService } from "./logging.service";
import { RunningContextService } from "./running-context.service";
import { PmTilesService } from "./pmtiles.service";
import { initialState } from "../reducers/initial-state";
import type { ApplicationState, Trace } from "../models";

const DATABASE_NAMES = ["ShareUrls", "Traces"];

const STATE_FILE = { path: "state.json", directory: Directory.Library };

describe("DatabaseService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideStore([]),
                DatabaseService,
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting(),
                {
                    provide: LoggingService,
                    useValue: {
                        info: vi.fn().mockName("LoggingService.info"),
                        warning: vi.fn().mockName("LoggingService.warning")
                    }
                },
                { provide: RunningContextService, useValue: { isMobile: false, isIFrame: false } },
                { provide: PmTilesService, useValue: {} }
            ]
        });
    });

    afterEach(async () => {
        const database = TestBed.inject(DatabaseService);
        await database.uninitialize();
        await database.deleteAllData();
    });

    it("Should delete every database it stores data in", inject([DatabaseService], async (service: DatabaseService) => {
        await service.initialize();
        await service.storeTrace({ id: "42" } as Trace);
        expect(await Dexie.exists("Traces")).toBe(true);

        await service.deleteAllData();

        for (const databaseName of DATABASE_NAMES) {
            expect(await Dexie.exists(databaseName)).toBe(false);
        }
    }));

    it("Should reset the state before deleting it, so that it is not stored again", inject([DatabaseService, Store], async (service: DatabaseService, store: Store) => {
        await service.initialize();
        const reset = vi.spyOn(store, "reset");

        await service.deleteAllData();

        expect(reset).toHaveBeenCalled();
    }));

    it("Should load the state it saved, with its dates and without the undo history", inject([DatabaseService, Store], async (service: DatabaseService, store: Store) => {
        (TestBed.inject(RunningContextService) as { isCapacitor: boolean }).isCapacitor = true;
        const date = new Date("2026-12-27T07:40:50Z");
        await service.initialize();
        store.reset({
            ...initialState,
            routes: { past: [[]], present: [{ id: "route", segments: [{ latlngs: [{ lat: 1, lng: 2, timestamp: date.toISOString() }] }] }], future: [] },
            tracesState: { traces: [{ id: "trace", timeStamp: date }] },
            shareUrlsState: { shareUrls: [], shareUrlsLastModifiedDate: date },
            paywallState: { ...initialState.paywallState, lastPaywallShownDate: date }
        });
        await service.uninitialize();
        store.reset(initialState);

        await service.initialize();

        const state = store.selectSnapshot((s: ApplicationState) => s);
        expect(state.routes.past).toEqual([]);
        expect(state.routes.present[0].segments[0].latlngs[0].timestamp).toBe(date.toISOString());
        expect(state.tracesState.traces[0].timeStamp).toEqual(date);
        expect(state.shareUrlsState.shareUrlsLastModifiedDate).toEqual(date);
        expect(state.paywallState.lastPaywallShownDate).toEqual(date);
        expect(state.offlineState.lastOfflineDetectedDate).toBeNull();
        expect(state.inMemoryState).toEqual(initialState.inMemoryState);
    }));

    it("Should load a route an older version saved while it was edited as a visible one and keep the hidden one hidden", inject([DatabaseService, Store], async (service: DatabaseService, store: Store) => {
        (TestBed.inject(RunningContextService) as { isCapacitor: boolean }).isCapacitor = true;
        await service.initialize();
        store.reset({
            ...initialState,
            routes: { past: [], present: [{ id: "edited", state: "Route" }, { id: "hidden", state: "Hidden" }, { id: "new", visible: false }], future: [] },
            routeEditingState: { ...initialState.routeEditingState, selectedRouteId: "edited", editMode: undefined }
        });
        await service.uninitialize();
        store.reset(initialState);

        await service.initialize();

        const state = store.selectSnapshot((s: ApplicationState) => s);
        expect(state.routes.present).toEqual([{ id: "edited", visible: true }, { id: "hidden", visible: false }, { id: "new", visible: false }]);
        expect(state.routeEditingState.editMode).toBe("None");
    }));

    it("Should not replace a state that can not be read with the initial one", inject([DatabaseService], async (service: DatabaseService) => {
        await Filesystem.writeFile({ ...STATE_FILE, data: "{", encoding: Encoding.UTF8 });

        await expect(service.initialize()).rejects.toThrow();

        expect((await Filesystem.readFile({ ...STATE_FILE, encoding: Encoding.UTF8 })).data).toBe("{");
    }));

    it("Should start from the initial state when the first save was cut in the middle", inject([DatabaseService, Store], async (service: DatabaseService, store: Store) => {
        await Filesystem.deleteFile(STATE_FILE).catch(() => { });
        await Filesystem.writeFile({ path: "state-new.json", directory: Directory.Library, data: "{\"routes", encoding: Encoding.UTF8 });

        await service.initialize();

        expect(store.selectSnapshot((s: ApplicationState) => s.configuration).version).toBe(initialState.configuration.version);
    }));

    it("Should move the state and the features waiting to be uploaded out of the databases they were in", inject([DatabaseService, Store], async (service: DatabaseService, store: Store) => {
        await Filesystem.deleteFile(STATE_FILE).catch(() => { });
        const stateDatabase = new Dexie("State");
        stateDatabase.version(1).stores({ state: "id" });
        await stateDatabase.table("state").put({
            id: "state",
            state: { ...initialState, offlineState: { ...initialState.offlineState, uploadPoiQueue: ["1"] } }
        });
        stateDatabase.close();
        const queueDatabase = new Dexie("UploadQueue");
        queueDatabase.version(1).stores({ uploadQueue: "properties.poiId" });
        await queueDatabase.table("uploadQueue").put({ type: "Feature", properties: { poiId: "1" } });
        queueDatabase.close();

        await service.initialize();

        expect(store.selectSnapshot((s: ApplicationState) => s.offlineState).uploadPoiQueue).toEqual(["1"]);
        expect(await service.getPoiFromUploadQueue("1")).toEqual({ type: "Feature", properties: { poiId: "1" } });
        const savedState = JSON.parse((await Filesystem.readFile({ ...STATE_FILE, encoding: Encoding.UTF8 })).data as string);
        expect(savedState.offlineState.uploadPoiQueue).toEqual(["1"]);
        expect(await Dexie.exists("State")).toBe(false);
        expect(await Dexie.exists("UploadQueue")).toBe(false);
    }));

    it("Should keep the database the state was in when it can not be saved to a file", inject([DatabaseService], async (service: DatabaseService) => {
        await Filesystem.deleteFile(STATE_FILE).catch(() => { });
        const stateDatabase = new Dexie("State");
        stateDatabase.version(1).stores({ state: "id" });
        await stateDatabase.table("state").put({ id: "state", state: initialState });
        stateDatabase.close();
        // a folder in the place of the file is what makes the save fail
        const folder = { path: "state-new.json", directory: Directory.Library };
        await Filesystem.deleteFile(folder).catch(() => { });
        await Filesystem.mkdir(folder);

        await expect(service.initialize()).rejects.toThrow();

        await Filesystem.rmdir(folder);
        expect(await Dexie.exists("State")).toBe(true);
        await Dexie.delete("State");
    }));

    it("Should keep a feature waiting to be uploaded until it is removed", inject([DatabaseService], async (service: DatabaseService) => {
        await service.initialize();
        const feature = { type: "Feature", properties: { poiId: "1" }, geometry: { type: "Point", coordinates: [1, 2] } } as GeoJSON.Feature;

        await service.addPoiToUploadQueue(feature);
        expect(await service.getPoiFromUploadQueue("1")).toEqual(feature);

        await service.removePoiFromUploadQueue("1");
        expect(await service.getPoiFromUploadQueue("1")).toBeNull();
    }));

    it("Should open an iframe in the language its address asks for", inject([DatabaseService, Store, RunningContextService], async (service: DatabaseService, store: Store, runningContextService: RunningContextService) => {
        (runningContextService as { isIFrame: boolean }).isIFrame = true;
        window.history.replaceState(null, "", "/share/1234?language=de");

        await service.initialize();

        expect(store.selectSnapshot((s: ApplicationState) => s.configuration).language.code).toBe("de");
        window.history.replaceState(null, "", "/");
    }));

    it("Should keep the default language of an iframe whose address asks for an unknown one", inject([DatabaseService, Store, RunningContextService], async (service: DatabaseService, store: Store, runningContextService: RunningContextService) => {
        (runningContextService as { isIFrame: boolean }).isIFrame = true;
        window.history.replaceState(null, "", "/share/1234?language=xx");
        const defaultLanguage = initialState.configuration.language;

        await service.initialize();

        expect(store.selectSnapshot((s: ApplicationState) => s.configuration).language).toBe(defaultLanguage);
        window.history.replaceState(null, "", "/");
    }));

    it("Should answer a slice tile the server does not have with a 404 and not as being offline",
        inject([DatabaseService, Store, PmTilesService, HttpTestingController],
            async (service: DatabaseService, store: Store, pmTilesService: PmTilesService, mockBackend: HttpTestingController) => {
                await service.initialize();
                pmTilesService.isOfflineFileAvailable = vi.fn().mockResolvedValue(false);
                const dispatch = vi.spyOn(store, "dispatch");

                const promise = service.getSliceTile("slice://mapeak.com/vector/data/raster-dem/14/9783/6797.webp");
                await vi.waitFor(() => mockBackend.expectOne("https://mapeak.com/vector/data/raster-dem/14/9783/6797.webp")
                    .flush(null, { status: 404, statusText: "Not Found" }));

                await expect(promise).rejects.toMatchObject({ status: 404 });
                expect(dispatch).not.toHaveBeenCalled();
            }
        )
    );

    it("Should read a slice tile from the offline file without asking the server shortly after the server could not be reached",
        inject([DatabaseService, PmTilesService, HttpTestingController],
            async (service: DatabaseService, pmTilesService: PmTilesService, mockBackend: HttpTestingController) => {
                await service.initialize();
                const offlineTile = new ArrayBuffer(1);
                pmTilesService.isOfflineFileAvailable = vi.fn().mockResolvedValue(true);
                pmTilesService.getTileByType = vi.fn().mockResolvedValue(offlineTile);

                const first = service.getSliceTile("slice://mapeak.com/vector/data/raster-dem/14/9783/6797.webp");
                await vi.waitFor(() => mockBackend.expectOne("https://mapeak.com/vector/data/raster-dem/14/9783/6797.webp")
                    .error(new ProgressEvent("error")));
                expect((await first).data).toBe(offlineTile);

                const second = await service.getSliceTile("slice://mapeak.com/vector/data/raster-dem/13/4891/3398.webp");

                mockBackend.expectNone("https://mapeak.com/vector/data/raster-dem/13/4891/3398.webp");
                expect(second.data).toBe(offlineTile);
            }
        )
    );

    it("Should ask the server again once a while passed since it could not be reached",
        inject([DatabaseService, PmTilesService, HttpTestingController],
            async (service: DatabaseService, pmTilesService: PmTilesService, mockBackend: HttpTestingController) => {
                await service.initialize();
                pmTilesService.isOfflineFileAvailable = vi.fn().mockResolvedValue(true);
                pmTilesService.getTileByType = vi.fn().mockResolvedValue(new ArrayBuffer(1));
                const now = Date.now();
                const dateNow = vi.spyOn(Date, "now").mockReturnValue(now);

                const first = service.getSliceTile("slice://mapeak.com/vector/data/raster-dem/14/9783/6797.webp");
                await vi.waitFor(() => mockBackend.expectOne("https://mapeak.com/vector/data/raster-dem/14/9783/6797.webp")
                    .error(new ProgressEvent("error")));
                await first;
                dateNow.mockReturnValue(now + 30000);

                const second = service.getSliceTile("slice://mapeak.com/vector/data/raster-dem/13/4891/3398.webp");
                await vi.waitFor(() => mockBackend.expectOne("https://mapeak.com/vector/data/raster-dem/13/4891/3398.webp")
                    .flush(new ArrayBuffer(2)));

                expect((await second).data.byteLength).toBe(2);
                dateNow.mockRestore();
            }
        )
    );
});
