import { HttpClient } from "@angular/common/http";
import { inject, Service } from "@angular/core";
import { firstValueFrom } from "rxjs";
import { timeout } from "rxjs/operators";
import { encode } from "base64-arraybuffer";

import { LoggingService } from "./logging.service";
import { Urls } from "../urls";
import type { OsmUserDetails, UserInfo } from "../models";

@Service()
export class OsmUserService {
    private readonly userIdToNameCache = new Map<string, string>();

    private readonly httpClient = inject(HttpClient);
    private readonly loggingService = inject(LoggingService);

    public async getUserName(userId: string): Promise<string> {
        if (this.userIdToNameCache.has(userId)) {
            return this.userIdToNameCache.get(userId);
        }
        const osmUser = await firstValueFrom(this.httpClient.get<OsmUserDetails>(Urls.osmUser + userId).pipe(timeout(5000)));
        this.userIdToNameCache.set(userId, osmUser.user.display_name);
        return osmUser.user.display_name;
    }

    /**
     * Gets the details of the user this session is logged-in as, this requires a token
     */
    public async getLoggedInUserInfo(): Promise<UserInfo> {
        const detailsJson = await firstValueFrom(this.httpClient.get<OsmUserDetails>(Urls.osmUserDetails).pipe(timeout(20000)));
        const userInfo = {
            displayName: detailsJson.user.display_name,
            id: detailsJson.user.id.toString(),
            changeSets: detailsJson.user.changesets.count,
            imageUrl: await this.getUserImage(detailsJson.user.img?.href)
        };
        this.userIdToNameCache.set(userInfo.id, userInfo.displayName);
        return userInfo;
    }

    /**
     * Downloads a user's picture as a data url, which can be stored and shown without a connection.
     * Falls back to the address of the picture, since a missing picture should not fail the login.
     */
    private async getUserImage(imageUrl: string): Promise<string> {
        if (!imageUrl) {
            return imageUrl;
        }
        try {
            const image = await firstValueFrom(this.httpClient.get(imageUrl, { responseType: "blob" }).pipe(timeout(5000)));
            return `data:${image.type};base64,${encode(await image.arrayBuffer())}`;
        } catch (ex) {
            this.loggingService.warning(`[OSM User] Failed to download the user's picture: ${(ex as Error).message}`);
            return imageUrl;
        }
    }
}
