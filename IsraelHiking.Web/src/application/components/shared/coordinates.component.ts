import { Component, inject, input, signal, OnInit } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { Dir } from "@angular/cdk/bidi";

import { DistancePipe } from "../../pipes/distance.pipe";
import { ResourcesService } from "../../services/resources.service";
import { ElevationProvider } from "../../services/elevation.provider";
import { CoordinatesService } from "../../services/coordinates.service";
import type { LatLngAltTime, NorthEast } from "../../models";

@Component({
    selector: "coordinates",
    templateUrl: "./coordinates.component.html",
    imports: [Dir, DecimalPipe, DistancePipe]
})
export class CoordinatesComponent implements OnInit {

    public readonly latlng = input<LatLngAltTime>();

    public readonly itmCoordinates = signal<NorthEast>(null);
    public readonly alt = signal<number>(undefined);

    public readonly resources = inject(ResourcesService);

    private readonly itmCoordinatesService = inject(CoordinatesService);
    private readonly elevationProvider = inject(ElevationProvider);

    public async ngOnInit(): Promise<void> {
        const coordinates = await this.itmCoordinatesService.toItm(this.latlng());
        if (coordinates.east > 100_000 && coordinates.north > 100_000 && coordinates.east < 300_000 && coordinates.north < 800_000) {
            this.itmCoordinates.set(coordinates);
        }
        const latlng = { ...this.latlng() };
        await this.elevationProvider.updateHeights([latlng]);
        this.alt.set(latlng.alt);
    }
}
