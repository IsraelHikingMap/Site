import { describe, beforeEach, it, expect } from "vitest";
import { TestBed, inject } from "@angular/core/testing";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { provideHttpClientTesting } from "@angular/common/http/testing";
import { provideStore } from "@ngxs/store";
import { Purchases } from "@revenuecat/purchases-capacitor";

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
});

