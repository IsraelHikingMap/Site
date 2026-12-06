import { Component, inject } from "@angular/core";
import { MatChipListbox, MatChipOption } from "@angular/material/chips";
import { NgClass } from "@angular/common";
import { Store } from "@ngxs/store";

import { AnalyticsDirective } from "../../../../../directives/analytics.directive";
import { ResourcesService } from "../../../../../services/resources.service";
import { ToggleCategoryVisibilityAction } from "../../../../../reducers/layers.reducer";
import { POINTS_OF_INTEREST_CATEGORIES } from "../../../../../reducers/initial-state";
import type { ApplicationState, Category } from "../../../../../models";

/** The categories of points the map shows, a chip each, so the layers and the list of the places nearby filter the same points */
@Component({
    selector: "poi-category-chips",
    templateUrl: "./poi-category-chips.component.html",
    imports: [MatChipListbox, MatChipOption, AnalyticsDirective, NgClass]
})
export class PoiCategoryChipsComponent {

    public readonly categories = POINTS_OF_INTEREST_CATEGORIES;

    public readonly resources = inject(ResourcesService);

    private readonly store = inject(Store);

    private readonly visiblePoisCategories = this.store.selectSignal((s: ApplicationState) => s.layersState.visiblePoisCategories);

    public toggleCategory(category: Category) {
        this.store.dispatch(new ToggleCategoryVisibilityAction(category.name));
    }

    public isCategoryVisible(category: Category): boolean {
        return this.visiblePoisCategories().includes(category.name);
    }
}
