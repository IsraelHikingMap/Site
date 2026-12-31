import { describe, beforeEach, it, expect, vi } from "vitest";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { inject, TestBed } from "@angular/core/testing";

import { LoggingService } from "./logging.service";
import { OsmUserService } from "./osm-user.service";
import { Urls } from "../urls";

describe("OsmUserService", () => {

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                OsmUserService,
                { provide: LoggingService, useValue: { warning: () => { } } },
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting()
            ]
        });
    });

    it("should return a OSM user display name when sending a osm id and cache it", inject([OsmUserService, HttpTestingController], async (service: OsmUserService, mockBackend: HttpTestingController) => {
        let promise = service.getUserName("12");
        mockBackend.match(r => r.url.startsWith(`${Urls.osmApi}user/12`))[0].flush({
            user: {
                display_name: "Osm User Name"
            }
        });

        const response = await promise;
        expect(response).toBe("Osm User Name");

        promise = service.getUserName("12");
        mockBackend.expectNone(r => r.url.startsWith(`${Urls.osmApi}user`));
        const response2 = await promise;
        expect(response2).toBe("Osm User Name");
    }));

    it("should get the details of the logged-in user with their picture as a data url and cache their name", inject([OsmUserService, HttpTestingController], async (service: OsmUserService, mockBackend: HttpTestingController) => {
        const promise = service.getLoggedInUserInfo();
        flushUserDetails(mockBackend, { href: "https://osm.org/user-image.png" });
        const imageRequest = await vi.waitFor(() => mockBackend.expectOne("https://osm.org/user-image.png"));
        imageRequest.flush(new Blob(["image"], { type: "image/png" }));

        const userInfo = await promise;
        expect(userInfo.id).toBe("12");
        expect(userInfo.displayName).toBe("Osm User Name");
        expect(userInfo.changeSets).toBe(42);
        expect(userInfo.imageUrl).toBe("data:image/png;base64," + btoa("image"));

        expect(await service.getUserName("12")).toBe("Osm User Name");
        mockBackend.expectNone(r => r.url.startsWith(Urls.osmUser + "12"));
    }));

    it("should get the address of the picture when it can't be downloaded", inject([OsmUserService, HttpTestingController], async (service: OsmUserService, mockBackend: HttpTestingController) => {
        const promise = service.getLoggedInUserInfo();
        flushUserDetails(mockBackend, { href: "https://osm.org/user-image.png" });
        const imageRequest = await vi.waitFor(() => mockBackend.expectOne("https://osm.org/user-image.png"));
        imageRequest.error(new ProgressEvent("error"));

        expect((await promise).imageUrl).toBe("https://osm.org/user-image.png");
    }));

    it("should get the details of a user without a picture", inject([OsmUserService, HttpTestingController], async (service: OsmUserService, mockBackend: HttpTestingController) => {
        const promise = service.getLoggedInUserInfo();
        flushUserDetails(mockBackend);

        expect((await promise).imageUrl).toBeUndefined();
    }));

    function flushUserDetails(mockBackend: HttpTestingController, img?: { href: string }) {
        mockBackend.expectOne(Urls.osmUserDetails).flush({
            user: { id: 12, display_name: "Osm User Name", changesets: { count: 42 }, img }
        });
    }
});
