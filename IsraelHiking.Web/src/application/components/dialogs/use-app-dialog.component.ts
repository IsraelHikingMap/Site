import { Component, computed, inject } from "@angular/core";
import { Dir } from "@angular/cdk/bidi";
import { MatButton, MatAnchor , MatIconButton } from "@angular/material/button";
import { MatDialog, MatDialogTitle, MatDialogClose, MatDialogActions } from "@angular/material/dialog";

import { Urls } from "../../urls";
import { AnalyticsDirective } from "../../directives/analytics.directive";
import { HashService } from "../../services/hash.service";
import { ResourcesService } from "../../services/resources.service";
import { RunningContextService } from "../../services/running-context.service";

@Component({
    selector: "use-app-dialog",
    templateUrl: "./use-app-dialog.component.html",
    imports: [MatIconButton, Dir, MatDialogTitle, MatButton, MatDialogClose, MatDialogActions, MatAnchor, AnalyticsDirective]
})
export class UseAppDialogComponent {
    private static readonly ANDROID_PACKAGE = "com.mapeak";

    public readonly resources = inject(ResourcesService);

    private readonly runningContextServive = inject(RunningContextService);
    private readonly hashService = inject(HashService);

    /**
     * On Android, opens the app on what the map shows, or the store when the app is not installed. A link to the site
     * itself would not do, as the browser does not hand a link to the site it was clicked on over to the app.
     */
    public readonly appAddress = computed(() => this.runningContextServive.isIos
        ? Urls.IOS_APP_URL
        : this.toAndroidIntent(this.hashService.href()));

    public static openDialog(dialog: MatDialog) {
        dialog.open(UseAppDialogComponent, {
            hasBackdrop: false,
            maxWidth: "100vw",
            width: "100%",
            position: {
                bottom: "0px"
            }
        });
    }

    private toAndroidIntent(href: string): string {
        const url = new URL(href);
        const scheme = url.protocol.replace(":", "");
        const fallback = encodeURIComponent(Urls.ANDROID_APP_URL);
        return `intent://${url.host}${url.pathname}${url.search}` +
            `#Intent;scheme=${scheme};package=${UseAppDialogComponent.ANDROID_PACKAGE};S.browser_fallback_url=${fallback};end`;
    }
}
