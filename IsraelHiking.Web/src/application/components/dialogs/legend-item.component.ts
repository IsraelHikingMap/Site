import { Component, inject, input, computed } from "@angular/core";
import { NgClass } from "@angular/common";
import { Dir } from "@angular/cdk/bidi";
import { MatTooltip } from "@angular/material/tooltip";

import { AnalyticsDirective } from "../../directives/analytics.directive";
import { MapService } from "../../services/map.service";
import { HIKING_MAP } from "../../reducers/initial-state";
import type { ResourcesService } from "../../services/resources.service";
import type { LatLngAltTime } from "../../models";

type LegendItemType = "POI" | "Way";

export interface ILegendItem {
    latlng: LatLngAltTime;
    zoom: number;
    title: string;
    type: LegendItemType;
    osmTags: string[];
    link: string;
    key: keyof ResourcesService;
}

@Component({
    selector: "legend-item",
    templateUrl: "./legend-item.component.html",
    imports: [NgClass, Dir, AnalyticsDirective, MatTooltip]
})
export class LegendItemComponent {

    public static readonly OSM_TAG_LINK = "osm-tag-link";
    public static readonly OSM_KEY_LINK = "osm-key-link";

    public readonly item = input<ILegendItem>();
    public readonly baseLayerKey = input<string>();


    private readonly mapService = inject(MapService);

    public readonly getLink = computed(() => {
        if (this.item().link === LegendItemComponent.OSM_KEY_LINK) {
            return `https://wiki.openstreetmap.org/wiki/Key:${this.item().osmTags[0].split("=")[0]}`;
        }
        if (this.item().link === LegendItemComponent.OSM_TAG_LINK) {
            return `https://wiki.openstreetmap.org/wiki/Tag:${this.item().osmTags[0].split(" ")[0]}`;
        }
        return this.item().link;
    });

    public moveToLocation() {
        this.mapService.flyTo(this.item().latlng, this.item().zoom);
    }

    public getImageAddress() {
        return `content/legend/${this.baseLayerKey() === HIKING_MAP ? "hike" : "bike"}_${this.item().key}.png`;
    }
}
