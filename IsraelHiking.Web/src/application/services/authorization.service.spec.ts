import { describe, beforeEach, vi, it, expect } from "vitest";
import { TestBed, inject } from "@angular/core/testing";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { provideStore, Store } from "@ngxs/store";

import { AuthorizationService } from "./authorization.service";
import { LoggingService } from "./logging.service";
import { OsmUserService } from "./osm-user.service";
import { RunningContextService } from "./running-context.service";
import { UserInfoReducer } from "../reducers/user.reducer";
import { Urls } from "../urls";
import type { ApplicationState } from "../models";

describe("AuthorizationService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideStore([UserInfoReducer]),
                {
                    provide: LoggingService,
                    useValue: {
                        info: () => { },
                        warning: vi.fn()
                    }
                },
                RunningContextService,
                OsmUserService,
                AuthorizationService,
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting()
            ]
        });
    });

    it("should not get the user details when initializing if the user is not logged in", inject([AuthorizationService, HttpTestingController, Store],
        async (service: AuthorizationService, mockBackend: HttpTestingController, store: Store) => {
            store.reset({
                userState: {
                    userInfo: null
                }
            });

            await service.initialize();

            expect(() => mockBackend.expectNone(Urls.osmUserDetails)).not.toThrow();
        }
    ));

    it("should refresh the user details when initializing", inject([AuthorizationService, HttpTestingController, Store],
        async (service: AuthorizationService, mockBackend: HttpTestingController, store: Store) => {
            store.reset({
                userState: {
                    userInfo: { id: "1", displayName: "old name" }
                }
            });

            await service.initialize();
            mockBackend.expectOne(Urls.osmUserDetails).flush({ user: { id: 1, display_name: "new name", changesets: { count: 1 } } });

            await vi.waitFor(() => expect(store.selectSnapshot((s: ApplicationState) => s.userState.userInfo.displayName)).toBe("new name"));
        }
    ));

    it("should keep the stored user details when initializing and OSM can't be reached", inject([AuthorizationService, HttpTestingController, Store, LoggingService],
        async (service: AuthorizationService, mockBackend: HttpTestingController, store: Store, loggingService: LoggingService) => {
            store.reset({
                userState: {
                    userInfo: { id: "1", displayName: "old name" }
                }
            });

            await service.initialize();
            mockBackend.expectOne(Urls.osmUserDetails).error(new ProgressEvent("error"));

            await vi.waitFor(() => expect(loggingService.warning).toHaveBeenCalled());
            expect(store.selectSnapshot((s: ApplicationState) => s.userState.userInfo.displayName)).toBe("old name");
        }
    ));

    it("should stay logged out when logging out while the user details are refreshed", inject([AuthorizationService, HttpTestingController, Store],
        async (service: AuthorizationService, mockBackend: HttpTestingController, store: Store) => {
            store.reset({
                userState: {
                    userInfo: { id: "1", displayName: "old name" }
                }
            });

            await service.initialize();
            service.logout();
            mockBackend.expectOne(Urls.osmUserDetails).flush({ user: { id: 1, display_name: "new name", changesets: { count: 1 } } });
            await new Promise(resolve => setTimeout(resolve));

            expect(service.isLoggedIn()).toBeFalsy();
        }
    ));
});
