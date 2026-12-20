import { HttpClient } from "@angular/common/http";
import { inject, Service } from "@angular/core";
import { firstValueFrom, timeout } from "rxjs";

import { GeoJSONUtils } from "./geojson-utils";
import type { ImageAttribution, ImageAttributionProvider } from "./image-attribution.service";
import { Urls } from "../urls";

type INatureRsponse = {
    query: {
        pages: Record<string, {
            pageid: number;
            ns: number;
            title: string;
            revisions: {
                "*": string;
            }[];
        }>;
    };
}

@Service()
export class INatureService implements ImageAttributionProvider {

    private readonly TIMEOUT = 3000;

    private readonly httpClient: HttpClient = inject(HttpClient);

    public async enritchFeatureFromINature(feature: GeoJSON.Feature): Promise<void> {
        const iNatureRef = feature.properties["ref:IL:inature"];
        const content = await this.getPageContent(iNatureRef);
        this.setImageWebsiteAndExternalDescription(content, feature, iNatureRef);
    }

    private setImageWebsiteAndExternalDescription(content: string, feature: GeoJSON.Feature, title: string) {
        feature.properties["poiExternalDescription:he"] = content.match(/סקירה=(.*)/)[1];
        GeoJSONUtils.setProperty(feature, "website", `${Urls.inature}/wiki/${title}`);
        const image = content.match(/תמונה=(.*)/)[1];
        const imageSrc = `${Urls.inature}/w/index.php?title=Special:Redirect/file/${image}`;
        GeoJSONUtils.setProperty(feature, "image", imageSrc);
    }

    private async getPageContent(title: string): Promise<string> {
        const address = `${Urls.inatureApi}?action=query&prop=revisions&rvprop=content&format=json&origin=*&titles=${title}`;
        const iNatureJson = await firstValueFrom(this.httpClient.get<INatureRsponse>(address).pipe(timeout(this.TIMEOUT)));
        const pageData = iNatureJson.query.pages[Object.keys(iNatureJson.query.pages)[0]];
        return pageData.revisions[0]["*"];
    }

    public isImageUrl(imageUrl: string): boolean {
        return imageUrl.includes("inature.info");
    }

    public async getAttributionForImage(imageUrl: string): Promise<ImageAttribution> {
        if (!this.isImageUrl(imageUrl)) {
            return null;
        }
        return {
            author: Urls.inature,
            url: Urls.inature
        };
    }
}
