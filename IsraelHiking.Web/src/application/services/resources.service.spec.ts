import { describe, beforeEach, vi, it, expect } from "vitest";
import { TestBed, inject } from "@angular/core/testing";
import { provideStore, Store } from "@ngxs/store";

import { ResourcesService } from "./resources.service";
import { Urls } from "../urls";
import { GetTextCatalogService } from "./gettext-catalog.service";

describe("ResourcesService", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideStore([]),
                {
                    provide: GetTextCatalogService,
                    useValue: {
                        getString: () => "",
                        loadRemote: () => Promise.resolve(),
                        setCurrentLanguage: () => { }
                    }
                },
                ResourcesService
            ]
        });
    });

    it("Should facilitate language change to english and raise event", inject([ResourcesService, Store],
        async (service: ResourcesService, store: Store) => {
            store.reset({
                configuration: {
                    language: {
                        code: "he"
                    }
                }
            });
            store.dispatch = vi.fn();

            await service.setLanguage("he");

            expect(service.getCurrentLanguageCodeSimplified()).toBe("he");
            expect(store.dispatch).toHaveBeenCalled();
        }
    ));

    it("Should facilitate translation", inject([ResourcesService, GetTextCatalogService],
        (service: ResourcesService, getText: GetTextCatalogService) => {
            vi.spyOn(getText, "getString").mockReturnValue("word's translation");

            expect(service.translate("word")).toBe("word's translation");
        }
    ));

    it("Should be able to test if a text contains hebrew", inject([ResourcesService], (service: ResourcesService) => {
        expect(service.hasRtlCharacters("שלום")).toBeTruthy();
        expect(service.hasRtlCharacters("1. שלום")).toBeTruthy();
        expect(service.hasRtlCharacters("1. نص عربي")).toBeTruthy();
        expect(service.hasRtlCharacters("hello")).toBeFalsy();
        expect(service.hasRtlCharacters("1. hello")).toBeFalsy();
        expect(service.hasRtlCharacters("1. Кейсария")).toBeFalsy();
    }));

    it("Should be able get the layout direction for titles", inject([ResourcesService], (service: ResourcesService) => {
        expect(service.getDirection("")).toBeUndefined();
        expect(service.getDirection("שלום")).toBe("rtl");
        expect(service.getDirection("1. שלום")).toBe("rtl");
        expect(service.getDirection("hello")).toBe("ltr");
        expect(service.getDirection("1. hello")).toBe("ltr");
    }));

    it("Should be able get the text alignment for titles", inject([ResourcesService], (service: ResourcesService) => {
        expect(service.getTextAlignment("שלום")).toBe("text-right");
        expect(service.getTextAlignment("1. שלום")).toBe("text-right");
        expect(service.getTextAlignment("hello")).toBe("text-left");
        expect(service.getTextAlignment("1. hello")).toBe("text-left");
    }));

    it("Should get null when trying to resize nu", inject([ResourcesService], (service: ResourcesService) => {
        expect(service.getResizedImageUrl(null, 1)).toBe(null);
    }));

    it("Should alter wikimedia url and resize it", inject([ResourcesService], (service: ResourcesService) => {
        const url = service.getResizedImageUrl("https://upload.wikimedia.org/wikipedia/commons/4/5/7.svg", 123);
        expect(url).toContain("123");
        expect(url).toContain("png");
    }));

    it("Should alter imgur url and resize it according to size", inject([ResourcesService], (service: ResourcesService) => {
        expect(service.getResizedImageUrl("https://i.imgur.com/456.png", 123)).toContain("456t");
        expect(service.getResizedImageUrl("https://i.imgur.com/456.png", 345)).toContain("456m");
        expect(service.getResizedImageUrl("https://i.imgur.com/456.png", 600)).toContain("456l");
        expect(service.getResizedImageUrl("https://i.imgur.com/456.png", 800)).toContain("456");
    }));

    it("Should after wikipedia file url", inject([ResourcesService], (service: ResourcesService) => {
        expect(service.getResizedImageUrl("File:456.png", 123)).toContain("Redirect/file/");
    }));

    it("Should ask the user images service for the size it needs", inject([ResourcesService], (service: ResourcesService) => {
        const url = `${Urls.userImages}/3a7f9c2e1b4d0a95f60c2d3e4f501b6c.jpg`;
        expect(service.getResizedImageUrl(url, 960)).toBe(`${url}?width=960`);
    }));

    it("Should keep a url that can not be resized as it is", inject([ResourcesService], (service: ResourcesService) => {
        const url = "https://api.panoramax.xyz/api/pictures/93a6d34d-14b4-4be3-bc92-1ae93b51260e/sd.jpg";
        expect(service.getResizedImageUrl(url, 123)).toBe(url);
    }));

    it("Should know an image on a host that can resize it can be resized", inject([ResourcesService], (service: ResourcesService) => {
        expect(service.canResizeImage("https://upload.wikimedia.org/wikipedia/commons/4/5/7.jpg")).toBe(true);
        expect(service.canResizeImage("https://i.imgur.com/456.png")).toBe(true);
        expect(service.canResizeImage(`${Urls.userImages}/3a7f9c2e1b4d0a95f60c2d3e4f501b6c.jpg`)).toBe(true);
    }));

    it("Should know an image on a host that can not resize it can not be resized", inject([ResourcesService], (service: ResourcesService) => {
        const url = "https://api.panoramax.xyz/api/pictures/93a6d34d-14b4-4be3-bc92-1ae93b51260e/sd.jpg";
        expect(service.canResizeImage(url)).toBe(false);
    }));

    it("Should know there is nothing to resize when there is no image", inject([ResourcesService], (service: ResourcesService) => {
        expect(service.canResizeImage(null)).toBe(false);
    }));

    it("should get long distance unit when language is Hebrew", inject([ResourcesService, Store], (service: ResourcesService, store: Store) => {
        store.reset({
            configuration: {
                language: {
                    code: "he"
                }
            }
        });
        expect(service.getLongDistanceUnitString("metric")).toBe("ק״מ");
    }));

    it("should get long distance unit when language is English", inject([ResourcesService, Store], (service: ResourcesService, store: Store) => {
        store.reset({
            configuration: {
                language: {
                    code: "en-US"
                }
            }
        });
        expect(service.getLongDistanceUnitString("imperial")).toBe("mi");
    }));

    it("should get short distance unit when language is Hebrew", inject([ResourcesService, Store], (service: ResourcesService, store: Store) => {
        store.reset({
            configuration: {
                language: {
                    code: "he"
                }
            }
        });
        expect(service.getShortDistanceUnitString("metric")).toBe("מ׳");
    }));

    it("should get short distance unit when language is English", inject([ResourcesService, Store], (service: ResourcesService, store: Store) => {
        store.reset({
            configuration: {
                language: {
                    code: "en-US"
                }
            }
        });
        expect(service.getShortDistanceUnitString("imperial")).toBe("ft");
    }));

    it("should get speed unit when language is Hebrew", inject([ResourcesService, Store], (service: ResourcesService, store: Store) => {
        store.reset({
            configuration: {
                language: {
                    code: "he"
                }
            }
        });
        expect(service.getSpeedUnitString("metric")).toBe("קמ״ש");
    }));

    it("should get speed unit when language is English", inject([ResourcesService, Store], (service: ResourcesService, store: Store) => {
        store.reset({
            configuration: {
                language: {
                    code: "en-US"
                }
            }
        });
        expect(service.getSpeedUnitString("imperial")).toBe("mph");
    }));

    it("should get date format from store", inject([ResourcesService, Store], (service: ResourcesService, store: Store) => {
        store.reset({
            configuration: {
                dateFormat: "dd-MM-yyyy"
            }
        });
        expect(service.getDateFormat()).toBe("dd-MM-yyyy");
    }));
});
