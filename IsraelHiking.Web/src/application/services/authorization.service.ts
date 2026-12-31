import { inject, Service } from "@angular/core";
import { HttpClient, HttpErrorResponse } from "@angular/common/http";
import { firstValueFrom } from "rxjs";
import { Store } from "@ngxs/store";
import { InAppBrowser } from "@capgo/capacitor-inappbrowser";

import { RunningContextService } from "./running-context.service";
import { LoggingService } from "./logging.service";
import { OsmUserService } from "./osm-user.service";
import { RestoreCredentials } from "./restore-credentials.plugin";
import { SetTokenAction, SetUserInfoAction } from "../reducers/user.reducer";
import { Urls } from "../urls";
import type { ApplicationState } from "../models";

@Service()
export class AuthorizationService {

    private static readonly OAUTH_CODE = "code";

    private readonly httpClient = inject(HttpClient);
    private readonly runningContextService = inject(RunningContextService);
    private readonly loggingService = inject(LoggingService);
    private readonly osmUserService = inject(OsmUserService);
    private readonly store = inject(Store);
    private readonly redirectUrl = this.runningContextService.isCapacitor ? Urls.mapeakAuthUrl : Urls.emptyAuthHtml;

    /**
     * Signs the user back in from the restore key the previous Android device backed up, or keeps the
     * key of the logged in user current, as Google Play requires apps with sign-in to restore it on a
     * new device. The key holds the OSM token itself, since no server of ours can vouch for the user.
     */
    public async initialize() {
        if (this.isLoggedIn()) {
            this.refreshUserDetails();
        }
        if (!this.isRestoreCredentialsSupported()) {
            return;
        }
        if (this.isLoggedIn()) {
            await this.createRestoreCredential();
            return;
        }
        try {
            const { userId: token } = await RestoreCredentials.getRestoreCredential();
            if (token == null) {
                return;
            }
            this.loggingService.info("[Authorization] Restoring the login of a previous device");
            this.store.dispatch(new SetTokenAction(token));
            await this.updateUserDetails();
        } catch (ex) {
            this.loggingService.error(`[Authorization] Failed to restore the login: ${(ex as Error).message}`);
            this.store.dispatch(new SetTokenAction(null));
            if (ex instanceof HttpErrorResponse && ex.status === 401) {
                await this.clearRestoreCredential();
            }
        }
    }

    public isLoggedIn(): boolean {
        const userState = this.store.selectSnapshot((s: ApplicationState) => s.userState);
        return userState.userInfo != null;
    }

    public logout() {
        this.store.dispatch(new SetUserInfoAction(null));
        this.store.dispatch(new SetTokenAction(null));
        this.clearRestoreCredential();
    }

    public async login(): Promise<void> {
        if (this.isLoggedIn()) {
            return;
        }
        this.loggingService.info("[Authorization] User initiated login");
        const params = new URLSearchParams({
            client_id: "jqxu2hhG-gUa-XUxiepzkQPZQf7iQguMC0sTVSRpaKE",
            redirect_uri: this.redirectUrl,
            response_type: "code",
            scope: "read_prefs write_api read_gpx write_gpx"
        });
        const result = await InAppBrowser.openSecureWindow({
            authEndpoint: Urls.osmAuth + "/authorize?" + params.toString(),
            redirectUri: this.redirectUrl,
            broadcastChannelName: "osm-api-auth-complete"
        });
        const redirectedUrl = new URL(result.redirectedUri);
        const code = redirectedUrl.searchParams.get(AuthorizationService.OAUTH_CODE);
        const accessToken = await this.getAccessToken(code);
        this.store.dispatch(new SetTokenAction(accessToken));
        await this.updateUserDetails();
        await this.createRestoreCredential();
    }

    private async getAccessToken(oauthCode: string): Promise<string> {
        const accessTokenUrl = Urls.osmAuth + "/token";
        const response = await firstValueFrom(this.httpClient.post<{ access_token: string }>(accessTokenUrl, null, {
            params: {
                client_id: "jqxu2hhG-gUa-XUxiepzkQPZQf7iQguMC0sTVSRpaKE",
                grant_type: "authorization_code",
                code: oauthCode,
                redirect_uri: this.redirectUrl
            },
            headers: { "Content-Type": "application/x-www-form-urlencoded" }
        }));
        return response.access_token;
    }

    private async updateUserDetails() {
        const userInfo = await this.osmUserService.getLoggedInUserInfo();
        this.store.dispatch(new SetUserInfoAction(userInfo));
        this.loggingService.info(`[Authorization] User ${userInfo.displayName} logged-in successfully`);
    };

    /**
     * Brings the stored details up to date, the picture included, and keeps them as they are when OSM can't be
     * reached. A user that logged out in the meantime stays logged out.
     */
    private async refreshUserDetails() {
        try {
            const userInfo = await this.osmUserService.getLoggedInUserInfo();
            if (this.isLoggedIn()) {
                this.store.dispatch(new SetUserInfoAction(userInfo));
            }
        } catch (ex) {
            this.loggingService.warning(`[Authorization] Failed to refresh the user details: ${(ex as Error).message}`);
        }
    }

    /**
     * Restore Credentials is an Android API, and Google Play's requirement for it is Android's alone.
     */
    private isRestoreCredentialsSupported(): boolean {
        return this.runningContextService.isCapacitor && !this.runningContextService.isIos;
    }

    private async createRestoreCredential() {
        if (!this.isRestoreCredentialsSupported()) {
            return;
        }
        const userState = this.store.selectSnapshot((s: ApplicationState) => s.userState);
        try {
            await RestoreCredentials.createRestoreCredential({ userId: userState.token, userName: userState.userInfo.displayName });
        } catch (ex) {
            this.loggingService.error(`[Authorization] Failed to create the restore credential: ${(ex as Error).message}`);
        }
    }

    private async clearRestoreCredential() {
        if (!this.isRestoreCredentialsSupported()) {
            return;
        }
        try {
            await RestoreCredentials.clearRestoreCredential();
        } catch (ex) {
            this.loggingService.error(`[Authorization] Failed to clear the restore credential: ${(ex as Error).message}`);
        }
    }

}
