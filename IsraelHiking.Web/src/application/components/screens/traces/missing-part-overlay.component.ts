import { Component, ViewEncapsulation, inject, input, model, output, signal, computed } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { Dir } from "@angular/cdk/bidi";
import { MatButton } from "@angular/material/button";
import { NgClass } from "@angular/common";
import { MatTooltip } from "@angular/material/tooltip";
import { firstValueFrom } from "rxjs";

import { CoordinatesComponent } from "../../shared/coordinates.component";
import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { ResourcesService } from "../../../services/resources.service";
import { ToastService } from "../../../services/toast.service";
import { Urls } from "../../../urls";
import type { LatLngAltTime } from "../../../models";

@Component({
    selector: "missing-part-overlay",
    templateUrl: "./missing-part-overlay.component.html",
    styleUrls: ["./missing-part-overlay.component.scss"],
    encapsulation: ViewEncapsulation.None,
    imports: [Dir, MatButton, NgClass, MatTooltip, AnalyticsDirective, CoordinatesComponent]
})
export class MissingPartOverlayComponent {

    public readonly latlng = input<LatLngAltTime>();

    public readonly feature = model<GeoJSON.Feature<GeoJSON.LineString>>();

    public removed = output();

    public readonly hideCoordinates = signal(true);

    public readonly resources = inject(ResourcesService);

    private readonly httpClient = inject(HttpClient);
    private readonly toastService = inject(ToastService);

    public readonly getHighwayType = computed(() => this.feature().properties.highway || "track");

    public readonly getColor = computed(() => this.feature().properties.colour || "none");

    public setHighwayType(highwayType: string) {
        this.feature.update(feature => ({ ...feature, properties: { ...feature.properties, highway: highwayType } }));
    }

    public setColor(color: string) {
        this.feature.update(feature => {
            const properties = { ...feature.properties, colour: color };
            if (color === "none") {
                delete properties.colour;
            }
            return { ...feature, properties };
        });
    }

    public async addMissingPartToOsm() {
        try {
            await firstValueFrom(this.httpClient.put(Urls.missingParts, this.feature()));
            this.toastService.success(this.resources.routeAddedSuccessfullyItWillTakeTime);
            this.remove();
        } catch (ex) {
            this.toastService.error(ex, this.resources.unableToSendRoute);
        }
    }

    public remove() {
        this.removed.emit();
    }
}
