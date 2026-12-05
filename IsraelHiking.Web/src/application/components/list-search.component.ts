import { Component, inject, input } from "@angular/core";
import { Dir } from "@angular/cdk/bidi";
import { MatFormField, MatPrefix } from "@angular/material/form-field";
import { MatInput } from "@angular/material/input";
import { Store } from "@ngxs/store";

import { ResourcesService } from "../services/resources.service";
import { SetSearchTermAction } from "../reducers/in-memory.reducer";

/**
 * Filters the list the screen shows, such as the shared routes, as the user types. Unlike the search of places it
 * has no results of its own, the screen narrows its list down to the term.
 */
@Component({
    selector: "list-search",
    templateUrl: "./list-search.component.html",
    imports: [Dir, MatFormField, MatPrefix, MatInput]
})
export class ListSearchComponent {
    public readonly placeholder = input.required<string>();

    public readonly resources = inject(ResourcesService);
    private readonly store = inject(Store);

    public updateSearchTerm(searchTerm: string) {
        this.store.dispatch(new SetSearchTermAction(searchTerm));
    }
}
