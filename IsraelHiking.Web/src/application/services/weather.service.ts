import { inject, Service } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { catchError, distinctUntilChanged, map, Observable, of, shareReplay, switchMap, timeout } from "rxjs";
import { Store } from "@ngxs/store";
import { getPosition } from "suncalc";

import { Urls } from "../urls";
import type { ApplicationState, WeatherCondition, WeatherForecast, WeatherForecastPeriod } from "../models";

/** The conditions drawn with the sun by day and with the moon by night */
const SKY_CONDITIONS: WeatherCondition[] = ["clear", "partly-cloudy"];

const HOUR_MILLISECONDS = 60 * 60 * 1000;

/** A forecast with the place it is for, which tells its days from its nights */
export type LocatedForecast = {
    forecast: WeatherForecast;
    latitude: number;
    longitude: number;
};

/**
 * The weather forecast of the map center, for the weather button in the toolbar and the weather panel. It is divided
 * into the days of the device's time zone, since that is the day the user plans in.
 */
@Service()
export class WeatherService {
    private readonly httpClient = inject(HttpClient);
    private readonly store = inject(Store);
    private readonly units = this.store.selectSignal((state: ApplicationState) => state.configuration.units);

    /**
     * Follows the map only while something that shows the weather is on the screen, and shares one request between
     * them. The center is rounded to about a kilometer, as the server keeps a forecast, so a small pan asks for nothing.
     * A forecast that can not be had is not logged - offline it is expected, and the server logs its own errors.
     */
    public readonly forecast$: Observable<LocatedForecast> = this.store.select((state: ApplicationState) => state.locationState).pipe(
        map(location => ({ lat: location.latitude.toFixed(2), lon: location.longitude.toFixed(2) })),
        distinctUntilChanged((previous, current) => previous.lat === current.lat && previous.lon === current.lon),
        switchMap(location => this.httpClient.get<WeatherForecast>(Urls.weather, {
            params: { ...location, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
        }).pipe(
            timeout(10000),
            map(forecast => ({ forecast, latitude: +location.lat, longitude: +location.lon })),
            catchError(() => of(null as LocatedForecast))
        )),
        shareReplay({ bufferSize: 1, refCount: true })
    );

    /** Whether the sun is up in the middle of a period, at the place the forecast is for */
    public isDaytime(period: WeatherForecastPeriod, located: LocatedForecast): boolean {
        const middle = new Date(new Date(period.start).getTime() + period.hours * HOUR_MILLISECONDS / 2);
        return getPosition(middle, located.latitude, located.longitude).altitude > 0;
    }

    public formatTemperature(celsius: number): string {
        return `${Math.round(this.units() === "imperial" ? celsius * 9 / 5 + 32 : celsius)}°`;
    }

    /** MET Norway's icon for a condition, the same icons yr.no shows, kept with the app's content */
    public getIconUrl(condition: WeatherCondition, isDaytime = true): string {
        const time = SKY_CONDITIONS.includes(condition) ? (isDaytime ? "-day" : "-night") : "";
        return `content/weather/${condition}${time}.svg`;
    }
}
