import { describe, beforeEach, it, expect } from "vitest";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { inject, TestBed } from "@angular/core/testing";
import { INatureService } from "./inature.service";

describe("INatureService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting(),
                INatureService
            ]
        });
    });

    it("Should enrich feature from iNature", inject([INatureService, HttpTestingController],
        async (service: INatureService, mockBackend: HttpTestingController) => {
            const feature = {
                properties: {
                    "ref:IL:inature": "123"
                }
            } as unknown as GeoJSON.Feature;
            const content = "content";
            const title = "title";
            const response = {
                query: {
                    pages: {
                        "123": {
                            title: title,
                            revisions: [{
                                "*": "נצ=1.2,2.3\nסקירה=description\nתמונה=image"
                            }],
                            extract: content
                        }
                    }
                }
            };
            // Act
            const promise = service.enritchFeatureFromINature(feature);
            mockBackend.match(r => r.url.includes("https://inature.info/w/api.php"))[0].flush(response);
            // Assert
            await promise;
            expect(feature.properties.image).toBe("https://inature.info/w/index.php?title=Special:Redirect/file/image");
        }
    ));

    it("should only claim iNature images", inject([INatureService], (service: INatureService) => {
        expect(service.isImageUrl("https://inature.info/w/index.php?title=Special:Redirect/file/image.jpg")).toBeTruthy();
        expect(service.isImageUrl("https://upload.wikimedia.org/image.jpeg")).toBeFalsy();
    }));

    it("should credit iNature for its images", inject([INatureService], async (service: INatureService) => {
        const attribution = await service.getAttributionForImage("https://inature.info/w/index.php?title=Special:Redirect/file/image.jpg");
        expect(attribution.author).toBe("https://inature.info");
        expect(attribution.url).toBe("https://inature.info");
    }));

    it("should return null attribution for an image that is not from iNature", inject([INatureService], async (service: INatureService) => {
        expect(await service.getAttributionForImage("https://upload.wikimedia.org/image.jpeg")).toBeNull();
    }));
});
