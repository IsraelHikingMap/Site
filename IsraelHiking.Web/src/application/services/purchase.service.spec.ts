import { describe, beforeEach, it, expect, vi } from "vitest";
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
import type { ApplicationState } from "../models";

describe("PurchaseService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideStore([OfflineReducer]),
                { provide: RunningContextService, useValue: { isCapacitor: true } },
                { provide: LoggingService, useValue: { info: () => { }, error: () => { } } },
                PurchaseService,
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting()
            ]
        });
    });

    it("should record the status of the app store and forget it on logout", inject([PurchaseService, Store, HttpTestingController],
        async (service: PurchaseService, store: Store, mockBackend: HttpTestingController) => {
            await Purchases.setMockWebResults({ shouldMockWebResults: true });
            resetStore(store, "1");
            service.initialize();
            const request = await vi.waitFor(() => mockBackend.expectOne(Urls.subscribed));
            request.flush(false);

            await vi.waitFor(() => expect(getSubscriptionStatus(store)).toBe("never had"));

            store.reset({ ...store.snapshot(), userState: { userInfo: null } });
            expect(getSubscriptionStatus(store)).toBe("not checked");
            await Purchases.setMockWebResults({ shouldMockWebResults: false });
        }
    ));

    it("should get the status of an entitlement", inject([PurchaseService], (service: PurchaseService) => {
        expect(service.getEntitlementStatus(createEntitlement(true, "2027-01-31T10:00:00Z"))).toBe("active (until 2027-01-31)");
        expect(service.getEntitlementStatus(createEntitlement(true, null))).toBe("active (no expiry)");
        expect(service.getEntitlementStatus(createEntitlement(false, "2026-11-02T10:00:00Z"))).toBe("expired 2026-11-02");
        expect(service.getEntitlementStatus(undefined)).toBe("never had");
    }));
});

function resetStore(store: Store, userId: string) {
    store.reset({
        userState: { userInfo: { id: userId } },
        offlineState: { isSubscribed: false, lastOfflineDetectedDate: null, subscriptionStatus: "not checked" },
        inMemoryState: { downloadedAreas: {} },
        paywallState: { lastPaywallShownDate: new Date(), appLaunchesSinceLastPaywallShown: 0 },
        configuration: { language: { code: "en-US" } }
    });
}

function getSubscriptionStatus(store: Store): string {
    return store.selectSnapshot((s: ApplicationState) => s.offlineState.subscriptionStatus);
}

function createEntitlement(isActive: boolean, expirationDate: string | null): PurchasesEntitlementInfo {
    return { isActive, expirationDate } as PurchasesEntitlementInfo;
}
