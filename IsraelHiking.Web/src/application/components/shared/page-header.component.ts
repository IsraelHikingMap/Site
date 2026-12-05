import { Component, inject } from "@angular/core";
import { RouterLink } from "@angular/router";
import { MatToolbar } from "@angular/material/toolbar";

import { MainMenuComponent } from "./main-menu.component";
import { ResourcesService } from "../../services/resources.service";

/**
 * The header of the screens of text - settings, faq, attribution and privacy policy - where searching for a place
 * is not what the user is after, so the logo takes the place of the search.
 */
@Component({
    selector: "page-header",
    templateUrl: "./page-header.component.html",
    imports: [MatToolbar, RouterLink, MainMenuComponent]
})
export class PageHeaderComponent {
    public readonly resources = inject(ResourcesService);
}
