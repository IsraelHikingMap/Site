import { Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { MatIconButton } from "@angular/material/button";
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader } from "@angular/material/expansion";
import { Store } from "@ngxs/store";

import { BottomSheetHeaderComponent } from "../../bottom-sheet-header.component";
import { ResourcesService } from "../../../services/resources.service";
import { SidebarService } from "../../../services/sidebar.service";
import { WeatherService } from "../../../services/weather.service";
import type { ApplicationState, WeatherForecast, WeatherForecastDay, WeatherForecastPeriod } from "../../../models";

/** The hour a coming day opens at, since a hike rarely starts before it */
const MORNING_HOUR = 8;

/** A day with fewer periods than this is in blocks of several hours, which fit on the screen from the first one */
const MIN_HOURLY_PERIODS = 5;

/** How many hours on each side of a change in the weather the timeline fades from one color to the next */
const FADE_HOURS = 1;

const HOUR_MILLISECONDS = 60 * 60 * 1000;

type TimelineSegment = {
    start: number;
    end: number;
    color: string;
};

export type WeatherHourDetails = {
    key: string;
    time: string;
    iconUrl: string;
    temperature: string;
};

export type WeatherTimeline = {
    start: number;
    width: number;
    colors: string;
};

export type WeatherDayDetails = {
    key: string;
    weekday: string;
    iconUrl: string;
    low: string;
    high: string;
    timeline: WeatherTimeline;
    hours: WeatherHourDetails[];
    morningIndex: number;
};

/**
 * The forecast of the coming week at the map center, a row per day that opens to the day hour by hour, the way the
 * common weather apps lay it out. The bar of a day is its timeline from midnight to midnight, colored by the weather
 * expected at each hour. A day's own icon is always the daytime one, as in those apps.
 */
@Component({
    selector: "weather-sidebar",
    templateUrl: "./weather-sidebar.component.html",
    imports: [MatIconButton, MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, BottomSheetHeaderComponent]
})
export class WeatherSidebarComponent {
    public readonly resources = inject(ResourcesService);

    private readonly sidebarService = inject(SidebarService);
    private readonly weatherService = inject(WeatherService);
    private readonly store = inject(Store);

    private readonly language = this.store.selectSignal((state: ApplicationState) => state.configuration.language);

    public readonly forecast = toSignal(this.weatherService.forecast$);

    public readonly days = computed(() => {
        const forecast = this.forecast();
        return (forecast?.days ?? []).map((day, index) => this.getDayDetails(day, index, forecast, this.language().code));
    });

    public close() {
        this.sidebarService.hide();
    }

    /** Scrolls the hours of a coming day to its morning, which today does not need as it starts at the current hour */
    public showMorning(day: WeatherDayDetails, strip: HTMLElement) {
        strip.children[day.morningIndex]?.scrollIntoView({ block: "nearest", inline: "start" });
    }

    private getDayDetails(day: WeatherForecastDay, index: number, forecast: WeatherForecast, language: string): WeatherDayDetails {
        const time = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" });
        return {
            key: day.date,
            weekday: new Intl.DateTimeFormat(language, { weekday: "short" }).format(new Date(`${day.date}T12:00`)),
            iconUrl: this.weatherService.getIconUrl(day.condition),
            low: this.weatherService.formatTemperature(day.temperatureMin),
            high: this.weatherService.formatTemperature(day.temperatureMax),
            timeline: this.getTimeline(this.getSegments(day.date, forecast)),
            hours: day.periods.map(period => ({
                key: period.start,
                time: time.format(new Date(period.start)),
                iconUrl: this.weatherService.getIconUrl(period.condition, this.weatherService.isDaytime(period, forecast)),
                temperature: this.weatherService.formatTemperature(period.temperature)
            })),
            morningIndex: index > 0 && day.periods.length >= MIN_HOURLY_PERIODS
                ? day.periods.findIndex(period => new Date(period.start).getHours() >= MORNING_HOUR)
                : -1
        };
    }

    /**
     * The segments of the same weather in a day, such as "2026-12-05", in hours since its midnight. All the periods are
     * looked at, as a period of several hours that starts in the evening covers the first hours of the next day as well.
     */
    private getSegments(date: string, forecast: WeatherForecast): TimelineSegment[] {
        const midnight = new Date(`${date}T00:00`).getTime();
        const segments: TimelineSegment[] = [];
        for (const period of forecast.days.flatMap(forecastDay => forecastDay.periods)) {
            const periodStart = (new Date(period.start).getTime() - midnight) / HOUR_MILLISECONDS;
            const start = Math.max(periodStart, 0);
            const end = Math.min(periodStart + period.hours, 24);
            if (end <= start) {
                continue;
            }
            const color = this.getColor(period, forecast);
            const last = segments[segments.length - 1];
            if (last?.color === color && last.end === start) {
                last.end = end;
            } else {
                segments.push({ start, end, color });
            }
        }
        return segments;
    }

    /** Draws each segment in its color, fading into the next one rather than changing at once */
    private getTimeline(segments: TimelineSegment[]): WeatherTimeline {
        const start = segments[0].start;
        const end = segments[segments.length - 1].end;
        const toPercent = (hour: number) => (hour - start) / (end - start) * 100;
        const stops = segments.flatMap(segment => {
            const fade = Math.min(FADE_HOURS, (segment.end - segment.start) / 2);
            return [`${segment.color} ${toPercent(segment.start + fade)}%`, `${segment.color} ${toPercent(segment.end - fade)}%`];
        });
        const direction = this.resources.direction === "rtl" ? "left" : "right";
        return {
            start: start / 24 * 100,
            width: (end - start) / 24 * 100,
            colors: `linear-gradient(to ${direction}, ${stops.join(", ")})`
        };
    }

    /**
     * The color of a condition on the timeline, taken from the weather icons - the yellow of the sun, paler when it is
     * partly cloudy, the grey of the clouds and the blues of the rain and the snow. A night without rain is dark.
     */
    private getColor(period: WeatherForecastPeriod, forecast: WeatherForecast): string {
        switch (period.condition) {
            case "clear":
            case "partly-cloudy":
                if (!this.weatherService.isDaytime(period, forecast)) {
                    return "#3c4650";
                }
                return period.condition === "clear" ? "#ffce47" : "#ffe08a";
            case "cloudy":
            case "fog":
                return "#b2b2b2";
            case "light-snow":
            case "snow":
            case "heavy-snow":
                return "#47c0e3";
            default:
                return "#0062bf";
        }
    }
}
