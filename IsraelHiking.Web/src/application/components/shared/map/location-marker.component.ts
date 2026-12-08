import { Component, inject, output, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { MapComponent, GeoJSONSourceComponent, LayerComponent } from "@maplibre/ngx-maplibre-gl";

import { ResourcesService } from "../../../services/resources.service";
import { LocationService, type LocationWithBearing } from "../../../services/location.service";
import { MapService } from "../../../services/map.service";
import { SpatialHelper } from "../../../services/spatial.helper";

/** The user's GPS position on a map, as an arrow pointing where they are heading inside the circle of its accuracy */
@Component({
    selector: "location-marker",
    templateUrl: "./location-marker.component.html",
    imports: [GeoJSONSourceComponent, LayerComponent]
})
export class LocationMarkerComponent {
    public readonly markerClick = output();

    public readonly resources = inject(ResourcesService);
    public readonly locationFeatures = signal<GeoJSON.FeatureCollection<GeoJSON.Geometry>>({ type: "FeatureCollection", features: [] });

    private readonly locationService = inject(LocationService);
    private readonly mapService = inject(MapService);
    private readonly mapComponent = inject(MapComponent);

    constructor() {
        this.updateLocationFeatures(this.locationService.getLocation());
        this.locationService.changed.pipe(takeUntilDestroyed()).subscribe(location => this.updateLocationFeatures(location));
        this.mapComponent.mapLoad.subscribe(async () => {
            const image = await this.mapComponent.mapInstance.loadImage(this.mapService.getFullUrl("content/gps-arrow.png"));
            this.mapComponent.mapInstance.addImage("gps-arrow", image.data);
        });
    }

    private updateLocationFeatures(location: LocationWithBearing | null) {
        const features: GeoJSON.Feature<GeoJSON.Geometry>[] = [];
        if (location != null) {
            features.push({
                type: "Feature",
                properties: { heading: location.bearing },
                geometry: {
                    type: "Point",
                    coordinates: SpatialHelper.toCoordinate(location.center)
                }
            });
            if (location.accuracy != null) {
                features.push(SpatialHelper.getCirclePolygonFeature(location.center, location.accuracy));
            }
        }
        this.locationFeatures.set({ type: "FeatureCollection", features });
    }
}
