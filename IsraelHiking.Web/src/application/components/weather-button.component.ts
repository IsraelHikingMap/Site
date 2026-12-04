import { Component, computed, inject } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { MatButton } from "@angular/material/button";
import { catchError, distinctUntilChanged, map, of, switchMap } from "rxjs";
import { Store } from "@ngxs/store";

import { AnalyticsDirective } from "../directives/analytics.directive";
import { ResourcesService } from "../services/resources.service";
import { LoggingService } from "../services/logging.service";
import { SidebarService } from "../services/sidebar.service";
import { WeatherService } from "../services/weather.service";
import { Urls } from "../urls";
import type { ApplicationState, WeatherForecast } from "../models";

/**
 * Today's weather at the center of the map, which opens the forecast of the coming days. It keeps the forecast
 * while it is shown, so the map center is only followed on the screen that shows the weather.
 */
@Component({
    selector: "weather-button",
    templateUrl: "./weather-button.component.html",
    imports: [MatButton, AnalyticsDirective]
})
export class WeatherButtonComponent {
    public readonly resources = inject(ResourcesService);

    private readonly httpClient = inject(HttpClient);
    private readonly loggingService = inject(LoggingService);
    private readonly sidebarService = inject(SidebarService);
    private readonly weatherService = inject(WeatherService);
    private readonly store = inject(Store);

    public readonly today = computed(() => {
        const day = this.weatherService.days()[0];
        return day ? {
            iconUrl: this.weatherService.getIconUrl(day.summary),
            high: this.weatherService.formatTemperature(day.high),
            low: this.weatherService.formatTemperature(day.low)
        } : null;
    });

    /**
     * The map center is rounded to about a kilometer, the same as the server keeps a forecast for, so that a small
     * pan does not ask for the same forecast again.
     */
    constructor() {
        this.store.select((state: ApplicationState) => state.locationState).pipe(
            map(location => ({ lat: location.latitude.toFixed(2), lon: location.longitude.toFixed(2) })),
            distinctUntilChanged((previous, current) => previous.lat === current.lat && previous.lon === current.lon),
            switchMap(params => this.httpClient.get<WeatherForecast>(Urls.weather, { params }).pipe(
                catchError((ex: Error) => {
                    this.loggingService.warning(`[Weather] Unable to get the forecast: ${ex.message}`);
                    return of(null as WeatherForecast);
                }),
                map(forecast => ({ forecast, params }))
            )),
            takeUntilDestroyed()
        ).subscribe(({ forecast, params }) => this.weatherService.setForecast(forecast, +params.lat, +params.lon));
    }

    public toggleForecast() {
        this.sidebarService.toggle("weather");
    }
}
