import { Component, inject } from "@angular/core";
import { MatTooltipModule } from "@angular/material/tooltip";
import { MatMiniFabButton } from "@angular/material/button";

import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { SidebarService } from "../../../services/sidebar.service";
import { ResourcesService } from "../../../services/resources.service";

@Component({
    selector: "nearby-button",
    templateUrl: "./nearby-button.component.html",
    imports: [MatTooltipModule, MatMiniFabButton, AnalyticsDirective]
})
export class NearbyButtonComponent {

    public readonly resources = inject(ResourcesService);
    private readonly sidebarService = inject(SidebarService);

    public toggleNearbySidebar() {
        this.sidebarService.toggle("nearby");
    }
}
