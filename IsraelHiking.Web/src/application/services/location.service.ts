import { EventEmitter, inject, computed, Service } from "@angular/core";
import { Store } from "@ngxs/store";

import { GeoLocationService } from "./geo-location.service";
import { DeviceOrientationService } from "./device-orientation.service";
import { MapService } from "./map.service";
import { LoggingService } from "./logging.service";
import { SelectedRouteService } from "./selected-route.service";
import { PaceCalculatorService } from "./pace-calculator.service";
import { IdleService } from "./idle.service";
import { RouteStrings } from "./hash.service";
import { SetFollowingAction, SetFollowingPausedAction, ToggleDistanceAction } from "../reducers/in-memory.reducer";
import type { ApplicationState, LatLngAltTime } from "../models";

export type LocationWithBearing = {
    center: LatLngAltTime;
    bearing: number;
    accuracy: number;
};

/**
 * How long the map takes to turn to a new compass heading. Kept close to the compass event interval, as each
 * heading interrupts the animation of the one before it and a longer animation leaves the map trailing behind.
 */
const COMPASS_ANIMATION_DURATION_MILLISECONDS = 150;

/**
 * The smallest change in compass heading that turns the map. Without it every reading starts a new animation that
 * cuts off the one before it, and maplibre only lands the map exactly on the GPS position when an animation runs to
 * its end, so a map that is never left to finish one wobbles and drifts away from the position.
 */
const MIN_COMPASS_BEARING_CHANGE_DEGREES = 3;

/**
 * How long the map takes to move to a new GPS position. About the time between positions when on the move, so the
 * map glides from one to the next instead of stopping in between.
 */
const GPS_ANIMATION_DURATION_MILLISECONDS = 1000;

/** How long the map takes to move back to the GPS position when it is centered on it again. */
export const CENTER_ANIMATION_DURATION_MILLISECONDS = 500;

/** The last speed the GPS reported together with a heading, and when it arrived. */
type GpsSpeedState = {
    speed: number;
    timestamp: number;
};

@Service()
export class LocationService {

    public readonly changed = new EventEmitter<LocationWithBearing | null>();
    private lastGpsSpeed: GpsSpeedState = null;
    private locationWithBearing: LocationWithBearing | null = null;

    private readonly geoLocationService = inject(GeoLocationService);
    private readonly deviceOrientationService = inject(DeviceOrientationService);
    private readonly mapService = inject(MapService);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly loggingService = inject(LoggingService);
    private readonly paceCalculatorService = inject(PaceCalculatorService);
    private readonly idleService = inject(IdleService);
    private readonly store = inject(Store);
    private readonly inMemoryStateSignal = this.store.selectSignal((state: ApplicationState) => state.inMemoryState);

    public readonly isFollowing = computed(() => {
        const inMemoryState = this.inMemoryStateSignal();
        return inMemoryState.following &&
            !inMemoryState.isFollowingPaused &&
            !this.selectedRouteService.isEditingRoute() &&
            inMemoryState.currentUrl !== RouteStrings.ROUTE_SHARES &&
            inMemoryState.currentUrl !== RouteStrings.ROUTE_TRACES &&
            !inMemoryState.currentUrl?.startsWith(RouteStrings.ROUTE_PUBLIC_ROUTES);
    });

    public async initialize() {
        await this.mapService.initializationPromise;
        this.geoLocationService.restoreTracking();
        this.deviceOrientationService.orientationChanged.subscribe((bearing: number) => {
            if (!this.isActive() || this.locationWithBearing == null) {
                return;
            }
            if (this.lastGpsSpeed != null && new Date().getTime() - this.lastGpsSpeed.timestamp < 5000) {
                return;
            }
            this.lastGpsSpeed = null;
            if (this.isSmallBearingChange(bearing)) {
                return;
            }
            this.locationWithBearing.bearing = bearing;
            this.changed.next(this.locationWithBearing);
            if (this.isFollowing()) {
                this.moveMapToGpsPosition(COMPASS_ANIMATION_DURATION_MILLISECONDS);
            }
        });

        this.geoLocationService.backToForeground.subscribe(() => {
            if (this.isFollowing()) {
                this.moveMapToGpsPosition(CENTER_ANIMATION_DURATION_MILLISECONDS);
            }
        });

        this.store.select((state: ApplicationState) => state.inMemoryState.isFollowingPaused).subscribe(isFollowingPaused => {
            if (isFollowingPaused) {
                return;
            }
            if (!this.isActive()) {
                return;
            }
            if (this.store.selectSnapshot((state: ApplicationState) => state.inMemoryState).distance) {
                this.store.dispatch(new ToggleDistanceAction());
            }
            if (this.isFollowing()) {
                this.moveMapToGpsPosition(CENTER_ANIMATION_DURATION_MILLISECONDS);
            }
        });

        this.store.select((state: ApplicationState) => state.gpsState.currentPosition).subscribe(position => {
            if (position != null) {
                this.handlePositionChange(position);
            }
        });

        this.idleService.onIdleStart.subscribe(() => this.resumeFollowing());
        this.idleService.watch();
    }

    /**
     * Hands the map back to following the GPS position once the user leaves the app alone, rather than a fixed
     * time after the map was moved, so a user who is still reading what they moved to is not pulled away from it.
     */
    private resumeFollowing() {
        if (this.inMemoryStateSignal().isFollowingPaused) {
            this.store.dispatch(new SetFollowingPausedAction(false));
        }
    }

    public async disable() {
        await this.geoLocationService.disable();
        await this.deviceOrientationService.disable();
        this.locationWithBearing = null;
        this.paceCalculatorService.clear();
        this.changed.next(this.locationWithBearing);
    }

    public enable() {
        this.geoLocationService.enable();
        this.deviceOrientationService.enable();
        this.store.dispatch(new SetFollowingAction(true));
        this.store.dispatch(new SetFollowingPausedAction(false));
    }

    public isActive() {
        return this.store.selectSnapshot((s: ApplicationState) => s.gpsState).tracking === "tracking";
    }

    public getLocation(): LocationWithBearing | null {
        return this.locationWithBearing;
    }

    public getLocationCenter(): LatLngAltTime | null {
        return this.locationWithBearing?.center;
    }

    public moveMapToGpsPosition(duration: number) {
        if (this.locationWithBearing == null) {
            return;
        }
        const center = this.locationWithBearing.center;
        const bearing = this.store.selectSnapshot((s: ApplicationState) => s.configuration).isKeepNorthUp
            ? 0
            : this.locationWithBearing.bearing;
        this.mapService.moveToWithCurrentZoom(center, bearing, duration);
    }

    private isSmallBearingChange(bearing: number): boolean {
        const delta = Math.abs(((bearing - this.locationWithBearing.bearing + 540) % 360) - 180);
        return delta < MIN_COMPASS_BEARING_CHANGE_DEGREES;
    }

    private handlePositionChange(position: GeolocationPosition) {
        if (this.locationWithBearing == null) {
            this.store.dispatch(new SetFollowingAction(true));
        }
        const validHeading = !isNaN(position.coords.heading) && position.coords.speed !== 0;
        let bearing = this.locationWithBearing?.bearing || 0;
        if (validHeading) {
            this.lastGpsSpeed = { speed: position.coords.speed, timestamp: new Date().getTime() };
            bearing = position.coords.heading;
        }
        if (isNaN(position.coords.latitude) || isNaN(position.coords.longitude)) {
            this.loggingService.warning("[Location] Ignoring invalid position: " + JSON.stringify(position));
            return;
        }
        this.locationWithBearing = {
            center: {
                lat: position.coords.latitude,
                lng: position.coords.longitude,
                alt: position.coords.altitude
            },
            bearing,
            accuracy: position.coords.accuracy
        };
        this.paceCalculatorService.updatePace(position.coords.speed);
        this.changed.next(this.locationWithBearing);
        if (this.isFollowing()) {
            this.moveMapToGpsPosition(GPS_ANIMATION_DURATION_MILLISECONDS);
        }
    }

    public async uninitialize() {
        await this.geoLocationService.uninitialize();
        await this.deviceOrientationService.disable();
    }
}