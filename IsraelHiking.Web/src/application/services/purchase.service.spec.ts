import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";
import { TestBed, inject } from "@angular/core/testing";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { provideStore, Store } from "@ngxs/store";
import { Purchases, type PurchasesEntitlementInfo } from "@revenuecat/purchases-capacitor";

import { PurchaseService } from "./purchase.service";
import { RunningContextService } from "./running-context.service";
import { LoggingService } from "./logging.service";
import { OfflineReducer } from "../reducers/offline.reducer";
import { Urls } from "../urls";

describe("PurchaseService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideStore([OfflineReducer]),
                { provide: RunningContextService, useValue: { isCapacitor: false } },
                { provide: LoggingService, useValue: { info: () => { }, error: () => { } } },
                PurchaseService,
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting()
            ]
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("should report a user that is not logged in", inject([PurchaseService, Store],
        (service: PurchaseService, store: Store) => {
            resetStore(store, null);
            service.initialize();

            expect(service.getSubscriptionStatus()).toBe("not logged in");
        }
    ));

    it("should report that nothing was checked until there is an answer", inject([PurchaseService, Store, HttpTestingController],
        async (service: PurchaseService, store: Store, mockBackend: HttpTestingController) => {
            resetStore(store, "1");
            service.initialize();
            mockBackend.expectOne(Urls.subscribed);

            expect(service.getSubscriptionStatus()).toBe("not checked");
        }
    ));

    it("should report an active subscription that only the server knows about", inject([PurchaseService, Store, HttpTestingController],
        async (service: PurchaseService, store: Store, mockBackend: HttpTestingController) => {
            resetStore(store, "1");
            service.initialize();
            mockBackend.expectOne(Urls.subscribed).flush(true);

            await vi.waitFor(() => expect(service.getSubscriptionStatus()).toBe("active (unknown expiry)"));
        }
    ));

    it("should report the error of the server", inject([PurchaseService, Store, HttpTestingController],
        async (service: PurchaseService, store: Store, mockBackend: HttpTestingController) => {
            resetStore(store, "1");
            service.initialize();
            mockBackend.expectOne(Urls.subscribed).flush(null, { status: 500, statusText: "Server Error" });

            await vi.waitFor(() => expect(service.getSubscriptionStatus()).toMatch(/^failed \(.*500 Server Error\)$/));
        }
    ));

    it("should report a server that did not answer in time", inject([PurchaseService, Store, HttpTestingController],
        async (service: PurchaseService, store: Store, mockBackend: HttpTestingController) => {
            vi.useFakeTimers();
            resetStore(store, "1");
            service.initialize();
            mockBackend.expectOne(Urls.subscribed);
            await vi.advanceTimersByTimeAsync(5000);

            expect(service.getSubscriptionStatus()).toBe("failed (Timeout has occurred)");
        }
    ));

    it("should forget the status of the previous user on logout", inject([PurchaseService, Store, HttpTestingController],
        async (service: PurchaseService, store: Store, mockBackend: HttpTestingController) => {
            resetStore(store, "1");
            service.initialize();
            mockBackend.expectOne(Urls.subscribed).flush(true);
            await vi.waitFor(() => expect(service.getSubscriptionStatus()).toBe("active (unknown expiry)"));

            setUserId(store, null);
            setUserId(store, "2");

            expect(service.getSubscriptionStatus()).toBe("not checked");
        }
    ));

    it("should keep the last answer when a check fails after a restart", inject([PurchaseService, Store, HttpTestingController],
        async (service: PurchaseService, store: Store, mockBackend: HttpTestingController) => {
            resetStore(store, "1", "not checked", "active (unknown expiry)");
            service.initialize();
            mockBackend.expectOne(Urls.subscribed).flush(null, { status: 0, statusText: "Unknown Error" });

            await vi.waitFor(() => expect(store.selectSnapshot(s => s.offlineState.serverSubscriptionStatus)).toBe("active (unknown expiry)"));
            expect(service.getSubscriptionStatus()).toBe("active (unknown expiry)");
        }
    ));

    it("should report a user that never had a subscription when both checks find nothing", inject([PurchaseService, Store, HttpTestingController, RunningContextService],
        async (service: PurchaseService, store: Store, mockBackend: HttpTestingController, runningContextService: RunningContextService) => {
            await Purchases.setMockWebResults({ shouldMockWebResults: true });
            (runningContextService as { isCapacitor: boolean }).isCapacitor = true;
            resetStore(store, "1");
            service.initialize();
            const request = await vi.waitFor(() => mockBackend.expectOne(Urls.subscribed));
            expect(service.getSubscriptionStatus()).toBe("not checked");
            request.flush(false);

            await vi.waitFor(() => expect(service.getSubscriptionStatus()).toBe("never had"));
            await Purchases.setMockWebResults({ shouldMockWebResults: false });
        }
    ));

    it("should get the status of an entitlement", inject([PurchaseService], (service: PurchaseService) => {
        expect(service.getEntitlementStatus(createEntitlement(true, "2027-01-31T10:00:00Z"))).toBe("active (until 2027-01-31)");
        expect(service.getEntitlementStatus(createEntitlement(true, null))).toBe("active (no expiry)");
        expect(service.getEntitlementStatus(createEntitlement(false, "2026-11-02T10:00:00Z"))).toBe("expired 2026-11-02");
        expect(service.getEntitlementStatus(undefined)).toBe("never had");
    }));

    it("should prefer the more conclusive status", inject([PurchaseService, Store], (service: PurchaseService, store: Store) => {
        expect(getMergedStatus(service, store, "active (no expiry)", "active (unknown expiry)")).toBe("active (no expiry)");
        expect(getMergedStatus(service, store, "active (no expiry)", "failed (server)")).toBe("active (no expiry)");
        expect(getMergedStatus(service, store, "expired 2026-11-02", "active (unknown expiry)")).toBe("active (unknown expiry)");
        expect(getMergedStatus(service, store, "expired 2026-11-02", "failed (server)")).toBe("expired 2026-11-02");
        expect(getMergedStatus(service, store, "failed (device)", "failed (server)")).toBe("failed (device)");
        expect(getMergedStatus(service, store, "never had", "failed (server)")).toBe("failed (server)");
        expect(getMergedStatus(service, store, "not checked", "failed (server)")).toBe("failed (server)");
        expect(getMergedStatus(service, store, "not checked", "never had")).toBe("not checked");
        expect(getMergedStatus(service, store, "never had", "never had")).toBe("never had");
    }));
});

function resetStore(store: Store, userId: string | null, deviceSubscriptionStatus = "not checked", serverSubscriptionStatus = "not checked") {
    store.reset({
        userState: { userInfo: userId == null ? null : { id: userId } },
        offlineState: { isSubscribed: false, lastOfflineDetectedDate: null, deviceSubscriptionStatus, serverSubscriptionStatus },
        inMemoryState: { downloadedAreas: {} },
        paywallState: { lastPaywallShownDate: new Date(), appLaunchesSinceLastPaywallShown: 0 },
        configuration: { language: { code: "en-US" } }
    });
}

function setUserId(store: Store, userId: string | null) {
    const state = store.snapshot();
    store.reset({ ...state, userState: { userInfo: userId == null ? null : { id: userId } } });
}

function getMergedStatus(service: PurchaseService, store: Store, deviceSubscriptionStatus: string, serverSubscriptionStatus: string): string {
    resetStore(store, "1", deviceSubscriptionStatus, serverSubscriptionStatus);
    return service.getSubscriptionStatus();
}

function createEntitlement(isActive: boolean, expirationDate: string | null): PurchasesEntitlementInfo {
    return { isActive, expirationDate } as PurchasesEntitlementInfo;
}
