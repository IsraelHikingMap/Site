import { Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { MatIconButton } from "@angular/material/button";
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader } from "@angular/material/expansion";
import { Store } from "@ngxs/store";

import { BottomSheetHeaderComponent } from "../../bottom-sheet-header.component";
import { ResourcesService } from "../../../services/resources.service";
import { SidebarService } from "../../../services/sidebar.service";
import { WeatherService, type LocatedForecast } from "../../../services/weather.service";
import type { ApplicationState, WeatherForecastDay, WeatherForecastPeriod } from "../../../models";

/** The hour a coming day opens at, since a hike rarely starts before it */
const MORNING_HOUR = 8;

/** A day with fewer periods than this is in blocks of several hours, which fit on the screen from the first one */
const MIN_HOURLY_PERIODS = 5;

/** How many hours on each side of a change in the weather the timeline fades from one color to the next */
const FADE_HOURS = 1;

const HOUR_MILLISECONDS = 60 * 60 * 1000;

type WeatherStretch = {
    start: number;
    end: number;
    color: string;
};

export type WeatherHourView = {
    key: string;
    time: string;
    iconUrl: string;
    temperature: string;
};

export type WeatherTimelineView = {
    start: number;
    width: number;
    colors: string;
};

export type WeatherDayView = {
    key: string;
    weekday: string;
    iconUrl: string;
    low: string;
    high: string;
    timeline: WeatherTimelineView;
    hours: WeatherHourView[];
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

    private readonly located = toSignal(this.weatherService.forecast$);

    public readonly forecast = computed(() => this.located()?.forecast);

    public readonly days = computed(() => {
        const located = this.located();
        return (located?.forecast.days ?? []).map((day, index) => this.toView(day, index, located, this.language().code));
    });

    public close() {
        this.sidebarService.hide();
    }

    /** Scrolls the hours of a coming day to its morning, which today does not need as it starts at the current hour */
    public showMorning(day: WeatherDayView, strip: HTMLElement) {
        strip.children[day.morningIndex]?.scrollIntoView({ block: "nearest", inline: "start" });
    }

    private toView(day: WeatherForecastDay, index: number, located: LocatedForecast, language: string): WeatherDayView {
        const time = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" });
        return {
            key: day.date,
            weekday: new Intl.DateTimeFormat(language, { weekday: "short" }).format(new Date(`${day.date}T12:00`)),
            iconUrl: this.weatherService.getIconUrl(day.condition),
            low: this.weatherService.formatTemperature(day.temperatureMin),
            high: this.weatherService.formatTemperature(day.temperatureMax),
            timeline: this.toTimeline(this.toStretches(day, located)),
            hours: day.periods.map(period => ({
                key: period.start,
                time: time.format(new Date(period.start)),
                iconUrl: this.weatherService.getIconUrl(period.condition, this.weatherService.isDaytime(period, located)),
                temperature: this.weatherService.formatTemperature(period.temperature)
            })),
            morningIndex: index > 0 && day.periods.length >= MIN_HOURLY_PERIODS
                ? day.periods.findIndex(period => new Date(period.start).getHours() >= MORNING_HOUR)
                : -1
        };
    }

    /**
     * The stretches of the same weather in a day, in hours since its midnight. All the periods are looked at, as a
     * period of several hours that starts in the evening covers the first hours of the next day as well.
     */
    private toStretches(day: WeatherForecastDay, located: LocatedForecast): WeatherStretch[] {
        const midnight = new Date(`${day.date}T00:00`).getTime();
        const stretches: WeatherStretch[] = [];
        for (const period of located.forecast.days.flatMap(forecastDay => forecastDay.periods)) {
            const periodStart = (new Date(period.start).getTime() - midnight) / HOUR_MILLISECONDS;
            const start = Math.max(periodStart, 0);
            const end = Math.min(periodStart + period.hours, 24);
            if (end <= start) {
                continue;
            }
            const color = this.toColor(period, located);
            const last = stretches[stretches.length - 1];
            if (last?.color === color && last.end === start) {
                last.end = end;
            } else {
                stretches.push({ start, end, color });
            }
        }
        return stretches;
    }

    /** Draws each stretch in its color, fading into the next one rather than changing at once */
    private toTimeline(stretches: WeatherStretch[]): WeatherTimelineView {
        const start = stretches[0].start;
        const end = stretches[stretches.length - 1].end;
        const toPercent = (hour: number) => (hour - start) / (end - start) * 100;
        const stops = stretches.flatMap(stretch => {
            const fade = Math.min(FADE_HOURS, (stretch.end - stretch.start) / 2);
            return [`${stretch.color} ${toPercent(stretch.start + fade)}%`, `${stretch.color} ${toPercent(stretch.end - fade)}%`];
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
    private toColor(period: WeatherForecastPeriod, located: LocatedForecast): string {
        switch (period.condition) {
            case "clear":
            case "partly-cloudy":
                if (!this.weatherService.isDaytime(period, located)) {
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
