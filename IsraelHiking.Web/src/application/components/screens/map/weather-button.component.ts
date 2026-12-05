import { Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { MatIconButton } from "@angular/material/button";

import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { ResourcesService } from "../../../services/resources.service";
import { SidebarService } from "../../../services/sidebar.service";
import { WeatherService } from "../../../services/weather.service";

/**
 * The weather at the center of the map - the weather now with today's high and low - which opens the forecast of the
 * coming days
 */
@Component({
    selector: "weather-button",
    templateUrl: "./weather-button.component.html",
    imports: [MatIconButton, AnalyticsDirective]
})
export class WeatherButtonComponent {
    public readonly resources = inject(ResourcesService);

    private readonly sidebarService = inject(SidebarService);
    private readonly weatherService = inject(WeatherService);

    private readonly forecast = toSignal(this.weatherService.forecast$);

    public readonly today = computed(() => {
        const forecast = this.forecast();
        const day = forecast?.days[0];
        if (!day) {
            return null;
        }
        const now = day.periods[0];
        return {
            iconUrl: this.weatherService.getIconUrl(now.condition, this.weatherService.isDaytime(now, forecast)),
            high: this.weatherService.formatTemperature(day.temperatureMax),
            low: this.weatherService.formatTemperature(day.temperatureMin)
        };
    });

    public toggleForecast() {
        this.sidebarService.toggle("weather");
    }
}
