import { Component, inject, input, output } from "@angular/core";
import { Router } from "@angular/router";
import { Dir } from "@angular/cdk/bidi";
import { NgClass } from "@angular/common";
import { MatButton } from "@angular/material/button";

import { AnalyticsDirective } from "../../../../directives/analytics.directive";
import { ResourcesService } from "../../../../services/resources.service";
import { RouteStrings } from "../../../../services/hash.service";
import { GeoJSONUtils } from "../../../../services/geojson-utils";
import { PoiService } from "../../../../services/poi.service";

@Component({
    selector: "cluster-overlay",
    templateUrl: "./cluster-overlay.component.html",
    styleUrls: ["./cluster-overlay.component.scss"],
    imports: [Dir, MatButton, AnalyticsDirective, NgClass]
})
export class ClusterOverlayComponent {

    public readonly features = input<GeoJSON.Feature[]>();

    public closed = output();
    public readonly resources = inject(ResourcesService);

    private readonly router = inject(Router);
    private readonly poiService = inject(PoiService);

    public getTitle(feature: GeoJSON.Feature) {
        return GeoJSONUtils.getTitle(feature, this.resources.getCurrentLanguageCodeSimplified());
    }

    public hasExtraData(feature: GeoJSON.Feature): boolean {
        return this.poiService.hasExtraData(feature, this.resources.getCurrentLanguageCodeSimplified());
    }

    public clickOnItem(feature: GeoJSON.Feature) {
        this.closed.emit();
        this.router.navigate([RouteStrings.POI, feature.properties.poiSource, feature.properties.identifier],
            { queryParams: { language: this.resources.getCurrentLanguageCodeSimplified() } });
    }

    /**
     * Return the icon color for the given a feature.
     * In case the icon color is black return the theme's on-surface color instead.
     * @param feature 
     * @returns 
     */
    public getIconColor(feature: GeoJSON.Feature): string {
        const color = feature.properties.poiIconColor;
        return color === "black" || color === "#000000" || color === "#000"
            ? "var(--mat-sys-on-surface)"
            : color;
    }
}
