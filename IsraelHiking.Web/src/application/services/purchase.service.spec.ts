import { describe, beforeEach, it, expect } from "vitest";
import { TestBed, inject } from "@angular/core/testing";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { provideHttpClientTesting } from "@angular/common/http/testing";
import { provideStore } from "@ngxs/store";
import { Purchases, type PurchasesEntitlementInfo } from "@revenuecat/purchases-capacitor";

import { PurchaseService } from "./purchase.service";
import { RunningContextService } from "./running-context.service";
import { LoggingService } from "./logging.service";

describe("PurchaseService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideStore([]),
                { provide: RunningContextService, useValue: { isCapacitor: true } },
                { provide: LoggingService, useValue: { info: () => { }, error: () => { } } },
                PurchaseService,
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting()
            ]
        });
    });

    it("should get the status from the app store", inject([PurchaseService], async (service: PurchaseService) => {
        await Purchases.setMockWebResults({ shouldMockWebResults: true });

        expect(await service.getSubscriptionStatus()).toBe("never had");
        await Purchases.setMockWebResults({ shouldMockWebResults: false });
    }));

    it("should get the status of an entitlement", inject([PurchaseService], (service: PurchaseService) => {
        expect(service.getEntitlementStatus(createEntitlement(true, "2027-01-31T10:00:00Z"))).toBe("active (until 2027-01-31)");
        expect(service.getEntitlementStatus(createEntitlement(true, null))).toBe("active (no expiry)");
        expect(service.getEntitlementStatus(createEntitlement(false, "2026-11-02T10:00:00Z"))).toBe("expired 2026-11-02");
        expect(service.getEntitlementStatus(undefined)).toBe("never had");
    }));
});

function createEntitlement(isActive: boolean, expirationDate: string | null): PurchasesEntitlementInfo {
    return { isActive, expirationDate } as PurchasesEntitlementInfo;
}
