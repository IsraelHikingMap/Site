import { inject, Service } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { catchError, distinctUntilChanged, map, Observable, of, shareReplay, switchMap } from "rxjs";
import { Store } from "@ngxs/store";
import { getPosition } from "suncalc";

import { LoggingService } from "./logging.service";
import { Urls } from "../urls";
import type { ApplicationState, WeatherCondition, WeatherForecast, WeatherForecastPeriod } from "../models";

/** A week, being as far ahead as a trip is usually planned */
const DAYS = 7;

/** The conditions drawn with the sun by day and with the moon by night */
const SKY_CONDITIONS: WeatherCondition[] = ["clear", "partly-cloudy"];

const HOUR_MILLISECONDS = 60 * 60 * 1000;

/** A forecast with the place it is for, which tells its days from its nights */
export type LocatedForecast = {
    forecast: WeatherForecast;
    latitude: number;
    longitude: number;
};

export type WeatherDay = {
    periods: WeatherForecastPeriod[];
    summary: WeatherForecastPeriod;
    low: number;
    high: number;
};

/**
 * The weather forecast of the map center, for the weather button in the toolbar and the weather panel. The days are
 * those of the device rather than of the location, since that is the day the user plans in.
 */
@Service()
export class WeatherService {
    private readonly httpClient = inject(HttpClient);
    private readonly loggingService = inject(LoggingService);
    private readonly store = inject(Store);
    private readonly units = this.store.selectSignal((state: ApplicationState) => state.configuration.units);

    /**
     * Follows the map only while something that shows the weather is on the screen, and shares one request between
     * them. The center is rounded to about a kilometer, as the server keeps a forecast, so a small pan asks for nothing.
     */
    public readonly forecast$: Observable<LocatedForecast> = this.store.select((state: ApplicationState) => state.locationState).pipe(
        map(location => ({ lat: location.latitude.toFixed(2), lon: location.longitude.toFixed(2) })),
        distinctUntilChanged((previous, current) => previous.lat === current.lat && previous.lon === current.lon),
        switchMap(params => this.httpClient.get<WeatherForecast>(Urls.weather, { params }).pipe(
            map(forecast => ({ forecast, latitude: +params.lat, longitude: +params.lon })),
            catchError((ex: Error) => {
                this.loggingService.warning(`[Weather] Unable to get the forecast: ${ex.message}`);
                return of(null as LocatedForecast);
            })
        )),
        shareReplay({ bufferSize: 1, refCount: true })
    );

    public getDays(located: LocatedForecast): WeatherDay[] {
        return this.groupByDay(located?.forecast.periods ?? []).slice(0, DAYS).map(periods => ({
            periods,
            summary: periods.find(p => this.coversNoon(p)) ?? periods[0],
            low: Math.min(...periods.map(p => p.temperatureMin)),
            high: Math.max(...periods.map(p => p.temperatureMax))
        }));
    }

    /** Whether the sun is up in the middle of a period, at the place the forecast is for */
    public isDaytime(period: WeatherForecastPeriod, located: LocatedForecast): boolean {
        const middle = new Date(new Date(period.start).getTime() + period.hours * HOUR_MILLISECONDS / 2);
        return getPosition(middle, located.latitude, located.longitude).altitude > 0;
    }

    public formatTemperature(celsius: number): string {
        return `${Math.round(this.units() === "imperial" ? celsius * 9 / 5 + 32 : celsius)}°`;
    }

    /** MET Norway's icon for the weather of a period, the same icons yr.no shows, kept with the app's content */
    public getIconUrl(period: WeatherForecastPeriod, located: LocatedForecast): string {
        const time = SKY_CONDITIONS.includes(period.condition) ? (this.isDaytime(period, located) ? "-day" : "-night") : "";
        return `content/weather/${period.condition}${time}.svg`;
    }

    private groupByDay(periods: WeatherForecastPeriod[]): WeatherForecastPeriod[][] {
        const periodsByDay = new Map<string, WeatherForecastPeriod[]>();
        for (const period of periods) {
            const day = new Date(period.start).toDateString();
            periodsByDay.set(day, [...(periodsByDay.get(day) ?? []), period]);
        }
        return [...periodsByDay.values()];
    }

    /** A day is summed up by the weather expected at its noon, or by its first period once noon has passed */
    private coversNoon(period: WeatherForecastPeriod): boolean {
        const startHour = new Date(period.start).getHours();
        return startHour <= 12 && 12 < startHour + period.hours;
    }
}
