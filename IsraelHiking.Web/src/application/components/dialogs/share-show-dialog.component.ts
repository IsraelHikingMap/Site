import { Component, inject, signal } from "@angular/core";
import { DatePipe, NgClass } from "@angular/common";
import { Router } from "@angular/router";
import { MAT_DIALOG_DATA, MatDialogClose, MatDialogContent, MatDialogTitle } from "@angular/material/dialog";
import { MatButton, MatIconButton } from "@angular/material/button";
import { MatTooltip } from "@angular/material/tooltip";
import { Dir } from "@angular/cdk/bidi";
import { CdkCopyToClipboard } from "@angular/cdk/clipboard";
import { Share } from "@capacitor/share";
import type { Immutable } from "immer";

import { DistancePipe } from "../../pipes/distance.pipe";
import { AnalyticsDirective } from "../../directives/analytics.directive";
import { DeviceProviderLogoComponent } from "../shared/device-provider-logo.component";
import { ShareUrlsService } from "../../services/share-urls.service";
import { ResourcesService } from "../../services/resources.service";
import { RunningContextService } from "../../services/running-context.service";
import { ToastService } from "../../services/toast.service";
import { RouteStrings } from "../../services/hash.service";
import { DeviceProvidersService } from "../../services/device-providers/device-providers.service";
import type { DeviceProviderId, ShareUrl } from "../../models";

@Component({
    selector: "app-share-show-dialog",
    templateUrl: "./share-show-dialog.component.html",
    imports: [MatButton, MatIconButton, MatDialogTitle, MatDialogContent, MatDialogClose, MatTooltip, Dir, CdkCopyToClipboard, DatePipe, DistancePipe, NgClass, AnalyticsDirective, DeviceProviderLogoComponent]
})
export class ShareShowDialogComponent {
    public readonly resources = inject(ResourcesService);
    public readonly shareUrl = inject<Immutable<ShareUrl>>(MAT_DIALOG_DATA);

    private readonly shareUrlsService = inject(ShareUrlsService);
    private readonly runningContextService = inject(RunningContextService);
    private readonly toastService = inject(ToastService);
    private readonly deviceProvidersService = inject(DeviceProvidersService);
    private readonly router = inject(Router);

    public readonly copiedToClipboard = signal(false);
    public readonly socialLinks = this.shareUrlsService.getShareSocialLinks(this.shareUrl);
    public readonly deviceProviders = this.deviceProvidersService.visibleProviders;

    public getImageFromShareId(width: number, height: number) {
        return this.shareUrlsService.getImageUrlFromShareId(this.shareUrl.id, width, height);
    }

    public getIconFromType() {
        return this.shareUrlsService.getIconFromType(this.shareUrl.type);
    }

    public isApp() {
        return this.runningContextService.isCapacitor;
    }

    public share() {
        Share.share({
            url: this.socialLinks.app
        });
    }

    public async sendToDevice(id: DeviceProviderId) {
        if (!this.deviceProvidersService.isConnected(id)) {
            this.toastService.confirm({
                type: "Custom",
                message: this.resources.connectServiceFirst,
                confirmAction: () => this.router.navigate([RouteStrings.ROUTE_SETTINGS]),
                customConfirmText: this.resources.settings,
                customDeclineText: this.resources.cancel
            });
            return;
        }
        const share = await this.shareUrlsService.getShareUrl(this.shareUrl.id);
        await this.deviceProvidersService.sendRoutes(id, share.dataContainer.routes);
    }
}
