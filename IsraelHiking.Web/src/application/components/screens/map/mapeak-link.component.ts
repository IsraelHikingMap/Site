import { Component, computed, inject } from "@angular/core";
import { MatTooltip } from "@angular/material/tooltip";

import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { HashService } from "../../../services/hash.service";
import { ResourcesService } from "../../../services/resources.service";
import { RunningContextService } from "../../../services/running-context.service";
import { Urls } from "../../../urls";

@Component({
    selector: "mapeak-link",
    templateUrl: "./mapeak-link.component.html",
    imports: [AnalyticsDirective, MatTooltip]
})
export class MapeakLinkComponent {

    public readonly resources = inject(ResourcesService);

    private readonly hashService = inject(HashService);
    private readonly runningContextService = inject(RunningContextService);

    public readonly target = this.runningContextService.isIFrame ? "_blank" : "";

    public readonly href = computed(() => this.runningContextService.isIFrame ? this.hashService.href() : Urls.baseAddress);

    public readonly tooltipText = computed(() => this.runningContextService.isIFrame ? this.resources.openInANewWindow : "");

    public readonly isIFrameMobile = this.runningContextService.isIFrame && this.runningContextService.isMobile;
}
