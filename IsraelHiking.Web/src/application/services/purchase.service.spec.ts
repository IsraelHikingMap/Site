import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";
import { TestBed, inject } from "@angular/core/testing";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { provideStore, Store } from "@ngxs/store";
import { Purchases, type PurchasesEntitlementInfo } from "@revenuecat/purchases-capacitor";

import { PurchaseService } from "./purchase.service";
import { RunningContextService } from "./running-context.service";
import { LoggingService } from "./logging.service";
import { Urls } from "../urls";

describe("PurchaseService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideStore([]),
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

    it("should forget the status of the previous user", inject([PurchaseService, Store, HttpTestingController],
        async (service: PurchaseService, store: Store, mockBackend: HttpTestingController) => {
            resetStore(store, "1");
            service.initialize();
            mockBackend.expectOne(Urls.subscribed).flush(true);
            await vi.waitFor(() => expect(service.getSubscriptionStatus()).toBe("active (unknown expiry)"));

            resetStore(store, null);
            expect(service.getSubscriptionStatus()).toBe("not logged in");

            resetStore(store, "2");
            expect(service.getSubscriptionStatus()).toBe("not checked");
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

    it("should get the status of an entitlement", () => {
        expect(PurchaseService.getEntitlementStatus(createEntitlement(true, "2027-01-31T10:00:00Z"))).toBe("active (until 2027-01-31)");
        expect(PurchaseService.getEntitlementStatus(createEntitlement(true, null))).toBe("active (no expiry)");
        expect(PurchaseService.getEntitlementStatus(createEntitlement(false, "2026-11-02T10:00:00Z"))).toBe("expired 2026-11-02");
        expect(PurchaseService.getEntitlementStatus(undefined)).toBe("never had");
    });

    it("should prefer the more conclusive status", () => {
        expect(PurchaseService.mergeSubscriptionStatuses("active (no expiry)", "active (unknown expiry)")).toBe("active (no expiry)");
        expect(PurchaseService.mergeSubscriptionStatuses("active (no expiry)", "failed (server)")).toBe("active (no expiry)");
        expect(PurchaseService.mergeSubscriptionStatuses("expired 2026-11-02", "active (unknown expiry)")).toBe("active (unknown expiry)");
        expect(PurchaseService.mergeSubscriptionStatuses("expired 2026-11-02", "failed (server)")).toBe("expired 2026-11-02");
        expect(PurchaseService.mergeSubscriptionStatuses("failed (device)", "failed (server)")).toBe("failed (device)");
        expect(PurchaseService.mergeSubscriptionStatuses("never had", "failed (server)")).toBe("failed (server)");
        expect(PurchaseService.mergeSubscriptionStatuses("not checked", "failed (server)")).toBe("failed (server)");
        expect(PurchaseService.mergeSubscriptionStatuses("not checked", "never had")).toBe("not checked");
        expect(PurchaseService.mergeSubscriptionStatuses("never had", "never had")).toBe("never had");
    });
});

function resetStore(store: Store, userId: string | null) {
    store.reset({
        userState: { userInfo: userId == null ? null : { id: userId } },
        offlineState: { isSubscribed: false, lastOfflineDetectedDate: null },
        inMemoryState: { downloadedAreas: {} },
        paywallState: { lastPaywallShownDate: new Date(), appLaunchesSinceLastPaywallShown: 0 },
        configuration: { language: { code: "en-US" } }
    });
}

function createEntitlement(isActive: boolean, expirationDate: string | null): PurchasesEntitlementInfo {
    return { isActive, expirationDate } as PurchasesEntitlementInfo;
}
