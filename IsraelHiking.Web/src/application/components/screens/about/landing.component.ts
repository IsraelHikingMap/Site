import { Component, HostListener, inject, signal } from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { MatToolbar } from "@angular/material/toolbar";

import { SearchComponent } from "../../shared/search/search.component";
import { MainMenuComponent } from "../../shared/main-menu.component";
import { AnalyticsDirective } from "../../../directives/analytics.directive";

import { ResourcesService } from "../../../services/resources.service";
import { RunningContextService } from "../../../services/running-context.service";
import { PurchaseService } from "../../../services/purchase.service";
import { RouteStrings } from "../../../services/hash.service";
import { Urls } from "../../../urls";
import type { SearchResultsPointOfInterest } from "../../../models";

@Component({
    selector: "landing",
    templateUrl: "./landing.component.html",
    imports: [RouterLink, MatToolbar, SearchComponent, MainMenuComponent, AnalyticsDirective]
})
export class LandingComponent {
    public readonly androidAppUrl: string = Urls.ANDROID_APP_URL;
    public readonly iosAppUrl: string = Urls.IOS_APP_URL;
    /** The header is see-through over the hero image and turns dark once the page scrolls under it */
    public readonly isScrolled = signal(false);

    public readonly resources = inject(ResourcesService);

    private readonly runningContextService = inject(RunningContextService);
    private readonly purchaseService = inject(PurchaseService);
    private readonly router = inject(Router);

    @HostListener("window:scroll", [])
    onWindowScroll() {
        this.isScrolled.set(window.scrollY > 50);
    }

    public openSearchResult(result: SearchResultsPointOfInterest) {
        this.router.navigate([RouteStrings.ROUTE_POI, result.source, result.id]);
    }

    public isMobile(): boolean {
        return this.runningContextService.isMobile;
    }

    public isApp(): boolean {
        return this.runningContextService.isCapacitor;
    }

    public isShowPurchaseButton(): boolean {
        return this.purchaseService.isPurchaseAvailable() || this.purchaseService.isRenewAvailable();
    }

    public order(): void {
        this.purchaseService.showPaywall();
    }
}