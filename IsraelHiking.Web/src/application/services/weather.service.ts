import { computed, inject, Service, signal } from "@angular/core";
import { Store } from "@ngxs/store";
import { getPosition } from "suncalc";

import type { ApplicationState, WeatherCondition, WeatherForecast, WeatherForecastPeriod } from "../models";

/** A week, being as far ahead as a trip is usually planned */
const DAYS = 7;

/** The conditions drawn with the sun by day and with the moon by night */
const SKY_CONDITIONS: WeatherCondition[] = ["clear", "partly-cloudy"];

const HOUR_MILLISECONDS = 60 * 60 * 1000;

type LocatedForecast = {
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
 * The weather forecast of the map center, which the weather button in the toolbar keeps and the weather panel
 * lays out. The days are those of the device rather than of the location, since that is the day the user plans in.
 */
@Service()
export class WeatherService {
    /** The forecast with the place it is for, which tells its days from its nights */
    private readonly located = signal<LocatedForecast>(null);

    public readonly forecast = computed(() => this.located()?.forecast);

    private readonly store = inject(Store);
    private readonly units = this.store.selectSignal((state: ApplicationState) => state.configuration.units);

    public readonly days = computed(() => this.groupByDay(this.forecast()?.periods ?? []).slice(0, DAYS).map(periods => ({
        periods,
        summary: periods.find(p => this.coversNoon(p)) ?? periods[0],
        low: Math.min(...periods.map(p => p.temperatureMin)),
        high: Math.max(...periods.map(p => p.temperatureMax))
    }) as WeatherDay));

    public setForecast(forecast: WeatherForecast, latitude: number, longitude: number) {
        this.located.set(forecast ? { forecast, latitude, longitude } : null);
    }

    /** Whether the sun is up in the middle of a period, at the place the forecast is for */
    public isDaytime(period: WeatherForecastPeriod): boolean {
        const { latitude, longitude } = this.located();
        const middle = new Date(new Date(period.start).getTime() + period.hours * HOUR_MILLISECONDS / 2);
        return getPosition(middle, latitude, longitude).altitude > 0;
    }

    public formatTemperature(celsius: number): string {
        return `${Math.round(this.units() === "imperial" ? celsius * 9 / 5 + 32 : celsius)}°`;
    }

    /** MET Norway's icon for the weather of a period, the same icons yr.no shows, kept with the app's content */
    public getIconUrl(period: WeatherForecastPeriod): string {
        const time = SKY_CONDITIONS.includes(period.condition) ? (this.isDaytime(period) ? "-day" : "-night") : "";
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
