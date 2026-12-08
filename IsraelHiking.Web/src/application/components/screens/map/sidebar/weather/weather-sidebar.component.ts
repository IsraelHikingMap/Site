import { Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { MatButton, MatIconButton } from "@angular/material/button";
import { MatDialog } from "@angular/material/dialog";
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader } from "@angular/material/expansion";
import { Store } from "@ngxs/store";

import { BottomSheetHeaderComponent } from "../../../../shared/bottom-sheet-header.component";
import { RainRadarDialogComponent } from "../../../../dialogs/rain-radar-dialog.component";
import { ResourcesService } from "../../../../../services/resources.service";
import { SidebarService } from "../../../../../services/sidebar.service";
import { WeatherService } from "../../../../../services/weather.service";
import type { ApplicationState, WeatherForecast, WeatherForecastDay, WeatherForecastPeriod } from "../../../../../models";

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
    imports: [MatButton, MatIconButton, MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, BottomSheetHeaderComponent]
})
export class WeatherSidebarComponent {
    public readonly resources = inject(ResourcesService);

    private readonly sidebarService = inject(SidebarService);
    private readonly weatherService = inject(WeatherService);
    private readonly store = inject(Store);
    private readonly matDialog = inject(MatDialog);

    private readonly language = this.store.selectSignal((state: ApplicationState) => state.configuration.language);

    public readonly forecast = toSignal(this.weatherService.forecast$);
    public readonly rainIconUrl = this.weatherService.getIconUrl("rain");

    public readonly days = computed(() => {
        const forecast = this.forecast();
        return (forecast?.days ?? []).map((day, index) => this.getDayDetails(day, index, forecast, this.language().code));
    });

    public close() {
        this.sidebarService.hide();
    }

    public showRainRadar() {
        RainRadarDialogComponent.openDialog(this.matDialog);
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
            timeline: this.getTimeline(this.getSegments(day, forecast)),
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
     * The segments of the same weather in a day, in hours since its midnight, drawn from the day's own periods - the
     * ones listed under it. A period of several hours stands for the hours around it, so the first one also covers the
     * hours before it when they are fewer than its own, which keeps a day of six hour periods full from midnight.
     */
    private getSegments(day: WeatherForecastDay, forecast: WeatherForecast): TimelineSegment[] {
        const midnight = new Date(`${day.date}T00:00`).getTime();
        const segments: TimelineSegment[] = [];
        for (const period of day.periods) {
            const periodStart = (new Date(period.start).getTime() - midnight) / HOUR_MILLISECONDS;
            const start = segments.length === 0 && periodStart < period.hours ? 0 : periodStart;
            const end = Math.min(periodStart + period.hours, 24);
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
     * The color of a condition on the timeline, a softened shade of the weather icons - the yellow of the sun, paler when
     * it is partly cloudy, the grey of the clouds and the blues of the rain and the snow. A night without rain is a
     * muted slate, dark enough to tell from the clouds.
     */
    private getColor(period: WeatherForecastPeriod, forecast: WeatherForecast): string {
        switch (period.condition) {
            case "clear":
            case "partly-cloudy":
                if (!this.weatherService.isDaytime(period, forecast)) {
                    return "#7b8794";
                }
                return period.condition === "clear" ? "#ffd666" : "#ffe9a8";
            case "cloudy":
            case "fog":
                return "#c9c9c9";
            case "light-snow":
            case "snow":
            case "heavy-snow":
                return "#93d4ee";
            default:
                return "#6fa3dc";
        }
    }
}
