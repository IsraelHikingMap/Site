import { Component, inject, input, output } from "@angular/core";
import { Dir } from "@angular/cdk/bidi";
import { MatFormField, MatPrefix } from "@angular/material/form-field";
import { MatInput } from "@angular/material/input";

import { ResourcesService } from "../../services/resources.service";

/**
 * Filters the list the screen shows, such as the shared routes, as the user types. Unlike the search of places it
 * has no results of its own, the screen narrows its list down to the term.
 */
@Component({
    selector: "list-search",
    templateUrl: "./list-search.component.html",
    styleUrls: ["./list-search.component.scss"],
    imports: [Dir, MatFormField, MatPrefix, MatInput]
})
export class ListSearchComponent {
    public readonly placeholder = input.required<string>();
    public readonly searchTermChange = output<string>();

    public readonly resources = inject(ResourcesService);
}
