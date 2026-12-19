import { Component, computed, inject } from "@angular/core";
import { MatButton } from "@angular/material/button";
import { Store } from "@ngxs/store";

import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { ResourcesService } from "../../../services/resources.service";
import { PurchaseService } from "../../../services/purchase.service";
import { RunningContextService } from "../../../services/running-context.service";
import type { ApplicationState } from "../../../models";

/** The web's way to offer the free month for a social media post, which the app offers when its paywall is closed */
@Component({
    selector: "social-post-offer",
    templateUrl: "./social-post-offer.component.html",
    imports: [MatButton, AnalyticsDirective]
})
export class SocialPostOfferComponent {

    public readonly resources = inject(ResourcesService);

    private readonly purchaseService = inject(PurchaseService);
    private readonly runningContextService = inject(RunningContextService);
    private readonly store = inject(Store);

    private readonly userInfo = this.store.selectSignal((s: ApplicationState) => s.userState.userInfo);
    private readonly isSubscribed = this.store.selectSignal((s: ApplicationState) => s.offlineState.isSubscribed);

    public readonly isShown = computed(() => !this.runningContextService.isCapacitor && this.userInfo() != null && !this.isSubscribed());

    public open() {
        this.purchaseService.openSherlockForm();
    }
}
