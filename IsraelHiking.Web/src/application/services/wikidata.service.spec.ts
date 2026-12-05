import { describe, beforeEach, it, expect, vi } from "vitest";
import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { inject, TestBed } from "@angular/core/testing";

import { WikidataService } from "./wikidata.service";
import { Urls } from "../urls";
import { ResourcesService } from "./resources.service";

describe("WikidataService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                WikidataService,
                {
                    provide: ResourcesService, useValue: {
                        getCurrentLanguageCodeSimplified: () => "he"
                    }
                },
                provideHttpClient(withInterceptorsFromDi()),
                provideHttpClientTesting()
            ]
        });
    });

    it("should create a feature from wikidata page id with all the relevant data", inject([WikidataService, HttpTestingController], async (serive: WikidataService, backend: HttpTestingController) => {
        const wikidataId = "Q123";
        const imageName = "image_name";
        const language = "he";
        const title = "he-test";
        const promise = serive.createFeatureFromPageId(wikidataId, language);

        backend.expectOne(r => r.url === `https://www.wikidata.org/w/rest.php/wikibase/v1/entities/items/${wikidataId}`).flush({
            sitelinks: {
                hewiki: {
                    title
                }
            },
            statements: {
                P625: [{
                    value: {
                        content: {
                            latitude: 1,
                            longitude: 2
                        }
                    }
                }],
                P18: [{
                    value: {
                        content: imageName
                    }
                }]
            }
        });
        (await vi.waitFor(() => backend.expectOne(r => r.url.startsWith(`https://commons.wikimedia.org/w/api.php?action=query&titles=File:${imageName}`)))).flush({
            query: {
                pages: {
                    "-1": {
                        imageinfo: [{
                            url: "image-url?utm_source=commons.wikimedia.org&utm_campaign=imageinfo"
                        }]
                    }
                }
            }
        });
        (await vi.waitFor(() => backend.expectOne(r => r.url.startsWith(`https://${language}.wikipedia.org/w/api.php?format=json&action=query&prop=extracts|pageimages&piprop=original&exintro=&redirects=1&explaintext=&titles=${title}`)))).flush({
            query: {
                pages: {
                    "1": {
                        extract: "external descriptiopn",
                        original: {
                            source: "image-url2?utm_source=he.wikipedia.org&utm_campaign=api"
                        }
                    }
                }
            }
        });

        const feature = await promise;
        expect(feature.properties.identifier).toBe(wikidataId);
        expect(feature.properties.poiId).toBe("Wikidata_" + wikidataId);
        expect(feature.properties.poiSource).toBe("Wikidata");
        expect(feature.properties.image).toBe("image-url");
        expect(feature.properties.image1).toBe("image-url2");
        expect(feature.properties.name).toBe(title);
        expect(feature.properties["poiExternalDescription:" + language]).toBe("external descriptiopn");
        expect(feature.geometry.type).toBe("Point");
        expect((feature.geometry as GeoJSON.Point).coordinates).toEqual([2, 1]);
    }));

    it("should create a feature from wikidata page id english title", inject([WikidataService, HttpTestingController], async (serive: WikidataService, backend: HttpTestingController) => {
        const wikidataId = "Q123";
        const language = "he";
        const title = "en-test";
        const promise = serive.createFeatureFromPageId(wikidataId, language);

        backend.expectOne(r => r.url === `https://www.wikidata.org/w/rest.php/wikibase/v1/entities/items/${wikidataId}`).flush({
            sitelinks: {
                enwiki: {
                    title
                }
            },
            statements: {
                P625: [{
                    value: {
                        content: {
                            latitude: 1,
                            longitude: 2
                        }
                    }
                }]
            }
        });
        (await vi.waitFor(() => backend.expectOne(r => r.url === `https://en.wikipedia.org/w/api.php?format=json&action=query&prop=extracts|pageimages&piprop=original&exintro=&redirects=1&explaintext=&titles=${title}&origin=*`))).flush({
            query: {
                pages: {
                    "1": {
                        extract: "external description",
                        original: {
                            source: "image-url2"
                        }
                    }
                }
            }
        });

        const feature = await promise;
        expect(feature.properties["name:en"]).toBe(title);
        expect(feature.properties.name).toBe(title);
        expect(feature.properties["description:en"]).toBe("external description");
        expect(feature.geometry.type).toBe("Point");
        expect((feature.geometry as GeoJSON.Point).coordinates).toEqual([2, 1]);
    }));

    it("should create a feature from wikidata page id with title from label", inject([WikidataService, HttpTestingController], async (serive: WikidataService, backend: HttpTestingController) => {
        const wikidataId = "Q123";
        const language = "he";
        const title = "en-test";
        const promise = serive.createFeatureFromPageId(wikidataId, language);

        backend.expectOne(r => r.url === `https://www.wikidata.org/w/rest.php/wikibase/v1/entities/items/${wikidataId}`).flush({
            labels: {
                en: title,
                mul: "default-name"
            },
            sitelinks: {},
            statements: {
                P625: [{
                    value: {
                        content: {
                            latitude: 1,
                            longitude: 2
                        }
                    }
                }]
            }
        });

        const feature = await promise;
        expect(feature.properties["name:en"]).toBe(title);
        expect(feature.properties.name).toBe("default-name");
        expect(feature.geometry.type).toBe("Point");
        expect((feature.geometry as GeoJSON.Point).coordinates).toEqual([2, 1]);
    }));


    it("should create a feature from wikidata page id without image and links but with description", inject([WikidataService, HttpTestingController], async (serive: WikidataService, backend: HttpTestingController) => {
        const wikidataId = "Q123";
        const language = "he";
        const promise = serive.createFeatureFromPageId(wikidataId, language);

        backend.expectOne(r => r.url === `https://www.wikidata.org/w/rest.php/wikibase/v1/entities/items/${wikidataId}`).flush({
            sitelinks: {},
            descriptions: {
                he: "description"
            },
            statements: {
                P625: [{
                    value: {
                        content: {
                            latitude: 1,
                            longitude: 2
                        }
                    }
                }]
            }
        });

        const feature = await promise;
        expect(feature.properties.image).toBeUndefined();
        expect(feature.properties.name).toBeUndefined();
        expect(feature.properties["description:" + language]).toBe("description");
        expect(feature.geometry.type).toBe("Point");
        expect((feature.geometry as GeoJSON.Point).coordinates).toEqual([2, 1]);
    }));

    it("should enrich feature that does not link to valid pages", inject([WikidataService, HttpTestingController], async (serive: WikidataService, backend: HttpTestingController) => {
        const wikidataId = "Q123";
        const imageName = "image_name";
        const language = "he";
        const title = "he-test";
        const feature: GeoJSON.Feature = {
            type: "Feature",
            geometry: {
                type: "Point",
                coordinates: [1, 2]
            },
            properties: {
                wikidata: wikidataId
            }
        };
        const promise = serive.enritchFeatureFromWikimedia(feature, language);

        backend.expectOne(r => r.url === `https://www.wikidata.org/w/rest.php/wikibase/v1/entities/items/${wikidataId}`).flush({
            sitelinks: {
                hewiki: {
                    title
                }
            },
            statements: {
                P625: [{
                    value: {
                        content: {
                            latitude: 1,
                            longitude: 2
                        }
                    }
                }],
                P18: [{
                    value: {
                        content: imageName
                    }
                }]
            }
        });
        (await vi.waitFor(() => backend.expectOne(r => r.url.startsWith(`https://commons.wikimedia.org/w/api.php?action=query&titles=File:${imageName}`)))).flush({
            query: {
                pages: {}
            }
        });
        (await vi.waitFor(() => backend.expectOne(r => r.url.startsWith(`https://${language}.wikipedia.org/w/api.php?format=json&action=query&prop=extracts|pageimages&piprop=original&exintro=&redirects=1&explaintext=&titles=${title}`)))).flush({
            query: {
                pages: {}
            }
        });

        await promise;
        expect(feature.properties.image).toBeUndefined();
        expect(feature.properties["description:" + language]).toBeUndefined();
    }));

    it("should enrich feature from the english article when there is none in the requested language", inject([WikidataService, HttpTestingController], async (serive: WikidataService, backend: HttpTestingController) => {
        const wikidataId = "Q123";
        const title = "en-test";
        const feature: GeoJSON.Feature = {
            type: "Feature",
            geometry: {
                type: "Point",
                coordinates: [1, 2]
            },
            properties: {
                wikidata: wikidataId
            }
        };
        const promise = serive.enritchFeatureFromWikimedia(feature, "he");

        backend.expectOne(r => r.url === `https://www.wikidata.org/w/rest.php/wikibase/v1/entities/items/${wikidataId}`).flush({
            sitelinks: {
                enwiki: {
                    title
                }
            },
            statements: {}
        });
        (await vi.waitFor(() => backend.expectOne(r => r.url.startsWith(`https://en.wikipedia.org/w/api.php?format=json&action=query&prop=extracts|pageimages&piprop=original&exintro=&redirects=1&explaintext=&titles=${title}`)))).flush({
            query: {
                pages: {
                    "1": {
                        extract: "english description"
                    }
                }
            }
        });

        await promise;
        expect(feature.properties["poiExternalDescription:en"]).toBe("english description");
        expect(feature.properties["poiExternalDescription:he"]).toBeUndefined();
    }));

    it("should enrich feature from an article in another language when there is none in the requested language or english", inject([WikidataService, HttpTestingController], async (serive: WikidataService, backend: HttpTestingController) => {
        const wikidataId = "Q123";
        const title = "de-test";
        const feature: GeoJSON.Feature = {
            type: "Feature",
            geometry: {
                type: "Point",
                coordinates: [1, 2]
            },
            properties: {
                wikidata: wikidataId
            }
        };
        const promise = serive.enritchFeatureFromWikimedia(feature, "he");

        backend.expectOne(r => r.url === `https://www.wikidata.org/w/rest.php/wikibase/v1/entities/items/${wikidataId}`).flush({
            sitelinks: {
                commonswiki: {
                    title: "Category:test"
                },
                dewikivoyage: {
                    title: "voyage-test"
                },
                dewiki: {
                    title
                }
            },
            statements: {}
        });
        (await vi.waitFor(() => backend.expectOne(r => r.url.startsWith(`https://de.wikipedia.org/w/api.php?format=json&action=query&prop=extracts|pageimages&piprop=original&exintro=&redirects=1&explaintext=&titles=${title}`)))).flush({
            query: {
                pages: {
                    "1": {
                        extract: "german description"
                    }
                }
            }
        });

        await promise;
        expect(feature.properties["poiExternalDescription:de"]).toBe("german description");
    }));

    it("should not enrich feature from a cebuano article", inject([WikidataService, HttpTestingController], async (serive: WikidataService, backend: HttpTestingController) => {
        const wikidataId = "Q123";
        const feature: GeoJSON.Feature = {
            type: "Feature",
            geometry: {
                type: "Point",
                coordinates: [1, 2]
            },
            properties: {
                wikidata: wikidataId
            }
        };
        const promise = serive.enritchFeatureFromWikimedia(feature, "he");

        backend.expectOne(r => r.url === `https://www.wikidata.org/w/rest.php/wikibase/v1/entities/items/${wikidataId}`).flush({
            sitelinks: {
                cebwiki: {
                    title: "ceb-test"
                }
            },
            statements: {}
        });

        await promise;
        backend.expectNone(r => r.url.startsWith("https://ceb.wikipedia.org"));
        expect(feature.properties["poiExternalDescription:ceb"]).toBeUndefined();
        expect(feature.properties.website).toBeUndefined();
    }));

    it("should prefer an article in another language over a cebuano one", inject([WikidataService, HttpTestingController], async (serive: WikidataService, backend: HttpTestingController) => {
        const wikidataId = "Q123";
        const title = "de-test";
        const feature: GeoJSON.Feature = {
            type: "Feature",
            geometry: {
                type: "Point",
                coordinates: [1, 2]
            },
            properties: {
                wikidata: wikidataId
            }
        };
        const promise = serive.enritchFeatureFromWikimedia(feature, "he");

        backend.expectOne(r => r.url === `https://www.wikidata.org/w/rest.php/wikibase/v1/entities/items/${wikidataId}`).flush({
            sitelinks: {
                cebwiki: {
                    title: "ceb-test"
                },
                dewiki: {
                    title
                }
            },
            statements: {}
        });
        (await vi.waitFor(() => backend.expectOne(r => r.url.startsWith(`https://de.wikipedia.org/w/api.php?format=json&action=query&prop=extracts|pageimages&piprop=original&exintro=&redirects=1&explaintext=&titles=${title}`)))).flush({
            query: {
                pages: {
                    "1": {
                        extract: "german description"
                    }
                }
            }
        });

        await promise;
        expect(feature.properties["poiExternalDescription:de"]).toBe("german description");
        expect(feature.properties["poiExternalDescription:ceb"]).toBeUndefined();
    }));

    const IMAGE_URL = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/IHM_Image.jpeg";

    const flushPage = (mockBackend: HttpTestingController, page: unknown, wikiPrefix = Urls.wikimediaCommons) =>
        mockBackend.match(r => r.url.startsWith(wikiPrefix))[0].flush({ query: { pages: { "-1": page } } });

    const pageWithArtist = (value: string) => ({ imageinfo: [{ extmetadata: { Artist: { value } } }] });

    it("should credit the artist of a wikimedia image", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage(IMAGE_URL);
            flushPage(mockBackend, pageWithArtist("hello"));

            const response = await promise;
            expect(response.author).toBe("hello");
            expect(response.url).toBe("https://commons.wikimedia.org/wiki/File:IHM_Image.jpeg");
        }
    ));

    it("should credit the attribution when there is no artist", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage(IMAGE_URL);
            flushPage(mockBackend, { imageinfo: [{ extmetadata: { Attribution: { value: "hello" } } }] });

            const response = await promise;
            expect(response.author).toBe("hello");
            expect(response.url).toBe("https://commons.wikimedia.org/wiki/File:IHM_Image.jpeg");
        }
    ));

    it("should credit an unknown author when the license is permissive", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage("https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Some_Image.jpeg");
            flushPage(mockBackend, { imageinfo: [{ extmetadata: { LicenseShortName: { value: "Cc-by-sa-3.0" } } }] });

            const response = await promise;
            expect(response.author).toBe("Unknown");
            expect(response.url).toBe("https://commons.wikimedia.org/wiki/File:Some_Image.jpeg");
        }
    ));

    it("should ignore the utm tracking parameters wikimedia adds to an image url", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage(IMAGE_URL + "?utm_source=commons.wikimedia.org&utm_campaign=api");
            flushPage(mockBackend, pageWithArtist("hello"));

            const response = await promise;
            expect(response.author).toBe("hello");
            expect(response.url).toBe("https://commons.wikimedia.org/wiki/File:IHM_Image.jpeg");
        }
    ));

    it("should return null when there is no author and no license", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage(IMAGE_URL);
            flushPage(mockBackend, { imageinfo: [{ extmetadata: { somthing: {} } }] });

            expect(await promise).toBeNull();
        }
    ));

    it("should get the attribution of a wikimedia commons file reference", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage("File:123.jpeg");
            flushPage(mockBackend, pageWithArtist("hello"));

            const response = await promise;
            expect(response.author).toBe("hello");
            expect(response.url).toBe("https://commons.wikimedia.org/wiki/File:123.jpeg");
        }
    ));

    it("should ask the wikipedia of the image's language", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage("https://upload.wikimedia.org/wikipedia/he/thumb/a/a1/IHM_Image.jpeg");
            flushPage(mockBackend, pageWithArtist("hello"), "https://he.wikipedia.org/");

            const response = await promise;
            expect(response.author).toBe("hello");
            expect(response.url).toBe("https://he.wikipedia.org/wiki/File:IHM_Image.jpeg");
        }
    ));

    // the multiple tags case is based on
    // https://upload.wikimedia.org/wikipedia/commons/b/b5/Historical_map_series_for_the_area_of_Al-Manara%2C_Palestine_%281870s%29.jpg
    it("should strip the html of the artist value", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const getAuthorOf = async (artist: string) => {
                const promise = service.getAttributionForImage(IMAGE_URL);
                flushPage(mockBackend, pageWithArtist(artist));
                return (await promise).author;
            };

            expect(await getAuthorOf("<span>hello</span>")).toBe("hello");
            expect(await getAuthorOf("<span>\thello\tworld</span>")).toBe("hello world");
            expect(await getAuthorOf("<p>Sources for historical series of maps as follows:\n</p>\n<ul><li>" +
                "<a href=\"https://en.wikipedia.org/wiki/PEF_Survey_of_Palestine\"" +
                " class=\"extiw\" title=\"w:PEF Survey of Palestine\">PEF Survey of Palestine" +
                "</a></li>\n<li><a href=\"https://en.wikipedia.org/wiki/Survey_of_Palestine\" " +
                "class=\"extiw\" title=\"w:Survey of Palestine\">Survey of Palestine</a></li></ul>" +
                "<p>Overlay from <a rel=\"nofollow\" class=\"external text\" href=\"https://palopenmaps.org\">" +
                "Palestine Open Maps</a>\n</p>\n<ul><li><a href=\"https://en.wikipedia.org/wiki/OpenStreetMap\" " +
                "class=\"extiw\" title=\"w:OpenStreetMap\">OpenStreetMap</a></li></ul>"))
                .toBe("Sources for historical series of maps as follows:\n" +
                    "PEF Survey of Palestine\n" +
                    "Survey of PalestineOverlay from Palestine Open Maps\n" +
                    "OpenStreetMap");
        }
    ));

    it("should return the author from the page content", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage(IMAGE_URL);
            flushPage(mockBackend, {
                imageinfo: [{ extmetadata: { somthing: {} } }],
                revisions: [{ "*": "|author=John Doe\n|date=2023-01-01" }]
            });

            expect((await promise).author).toBe("John Doe");
        }
    ));

    it("should return the author from a link in the page content", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage(IMAGE_URL);
            flushPage(mockBackend, {
                imageinfo: [{ extmetadata: { somthing: {} } }],
                revisions: [{ "*": "|author=[//www.openstreetmap.org/user/osm-user OSM User]" }]
            });

            expect((await promise).author).toBe("OSM User");
        }
    ));

    it("should get the images of a feature from its wikimedia_commons tag and ignore categories", inject([WikidataService], (service: WikidataService) => {
        const feature = {
            properties: {
                wikimedia_commons: "File:First.jpg; Category:Some_Category ;File:Second.jpg"
            }
        } as unknown as GeoJSON.Feature;

        expect(service.getImageUrls(feature)).toEqual(["File:First.jpg", "File:Second.jpg"]);
    }));

    it("should not get images from a feature without a wikimedia_commons tag", inject([WikidataService], (service: WikidataService) => {
        expect(service.getImageUrls({ properties: { name: "some name" } } as unknown as GeoJSON.Feature)).toEqual([]);
    }));

    it("should claim wikimedia images but not placeholders and svg files", inject([WikidataService], (service: WikidataService) => {
        expect(service.isImageUrl("File:Some_Image.jpg")).toBeTruthy();
        expect(service.isImageUrl("https://upload.wikimedia.org/wikipedia/commons/a/a1/Image.jpeg")).toBeTruthy();
        expect(service.isImageUrl("https://upload.wikimedia.org/wikipedia/commons/b/b6/Building_no_free_image_yet-he.png")).toBeFalsy();
        expect(service.isImageUrl("https://upload.wikimedia.org/wikipedia/commons/b/b6/1.svg")).toBeFalsy();
        expect(service.isImageUrl("https://upload.wikimedia.org/wikipedia/commons/b/b6/2.svg.png")).toBeFalsy();
        expect(service.isImageUrl("https://www.example.com/image.png")).toBeFalsy();
    }));

    it("should return null attribution when wikimedia has no page for the image", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage("https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/IHM_Image.jpeg");
            mockBackend.match(r => r.url.startsWith(Urls.wikimediaCommons))[0].flush({ query: { pages: {} } });

            expect(await promise).toBeNull();
        }
    ));

    it("should return null attribution when the page content has no author and no permissive license", inject([WikidataService, HttpTestingController],
        async (service: WikidataService, mockBackend: HttpTestingController) => {
            const promise = service.getAttributionForImage("https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/IHM_Image.jpeg");
            mockBackend.match(r => r.url.startsWith(Urls.wikimediaCommons))[0].flush({
                query: {
                    pages: {
                        "-1": {
                            imageinfo: [{ extmetadata: { LicenseShortName: { value: "CC BY-NC" } } }],
                            revisions: [{ "*": "{{Information|description=no author here}}" }]
                        }
                    }
                }
            });

            expect(await promise).toBeNull();
        }
    ));
})
