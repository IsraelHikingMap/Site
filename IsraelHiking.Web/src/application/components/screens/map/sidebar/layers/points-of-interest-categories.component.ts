import { Component, inject, computed } from "@angular/core";
import { MatButton, MatIconButton } from "@angular/material/button";
import { NgClass } from "@angular/common";
import { Store } from "@ngxs/store";

import { PoiCategoryChipsComponent } from "./poi-category-chips.component";
import { AnalyticsDirective } from "../../../../../directives/analytics.directive";
import { ResourcesService } from "../../../../../services/resources.service";
import { SidebarService } from "../../../../../services/sidebar.service";
import { TogglePoisCategoriesVisibilityAction } from "../../../../../reducers/layers.reducer";
import type { ApplicationState } from "../../../../../models";

@Component({
    selector: "points-of-interest-categories",
    templateUrl: "./points-of-interest-categories.component.html",
    imports: [MatButton, MatIconButton, AnalyticsDirective, NgClass, PoiCategoryChipsComponent]
})
export class PointsOfInterestCategoriesComponent {

    public readonly resources = inject(ResourcesService);

    private readonly store = inject(Store);
    private readonly sidebarService = inject(SidebarService);

    private readonly layersState = this.store.selectSignal((s: ApplicationState) => s.layersState);

    public readonly isCategoryGroupVisible = computed(() => this.layersState().visiblePoisCategories.length > 0);

    public toggleVisibility() {
        this.store.dispatch(new TogglePoisCategoriesVisibilityAction());
    }

    /** Swaps the layers for the places nearby, which need the map that the layers cover on a phone */
    public showNearby() {
        this.sidebarService.show("nearby");
    }
}
