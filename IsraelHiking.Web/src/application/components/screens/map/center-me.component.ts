import { Component, inject, computed } from "@angular/core";

import { MatButton } from "@angular/material/button";
import { Store } from "@ngxs/store";

import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { ResourcesService } from "../../../services/resources.service";
import { SelectedRouteService } from "../../../services/selected-route.service";
import { SetFollowingPausedAction } from "../../../reducers/in-memory.reducer";
import type { ApplicationState } from "../../../models";

@Component({
    selector: "center-me",
    templateUrl: "./center-me.component.html",
    imports: [MatButton, AnalyticsDirective]
})
export class CenterMeComponent {

    public readonly resources = inject(ResourcesService);

    private readonly store = inject(Store);
    private readonly selectedRouteService = inject(SelectedRouteService);

    private readonly inMemoryState = this.store.selectSignal((s: ApplicationState) => s.inMemoryState);
    private readonly tracking = this.store.selectSignal((s: ApplicationState) => s.gpsState.tracking);

    public readonly showButton = computed(() =>
        this.inMemoryState().isFollowingPaused &&
        this.inMemoryState().following &&
        this.tracking() === "tracking" &&
        !this.selectedRouteService.isEditingRoute());

    public centerMe() {
        this.store.dispatch(new SetFollowingPausedAction(false));
    }
}
