import { Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { MatButton } from "@angular/material/button";

import { AnalyticsDirective } from "../directives/analytics.directive";
import { ResourcesService } from "../services/resources.service";
import { SidebarService } from "../services/sidebar.service";
import { WeatherService } from "../services/weather.service";

/**
 * Today's weather at the center of the map, which opens the forecast of the coming days
 */
@Component({
    selector: "weather-button",
    templateUrl: "./weather-button.component.html",
    imports: [MatButton, AnalyticsDirective]
})
export class WeatherButtonComponent {
    public readonly resources = inject(ResourcesService);

    private readonly sidebarService = inject(SidebarService);
    private readonly weatherService = inject(WeatherService);

    private readonly located = toSignal(this.weatherService.forecast$);

    public readonly today = computed(() => {
        const located = this.located();
        const day = this.weatherService.getDays(located)[0];
        return day ? {
            iconUrl: this.weatherService.getIconUrl(day.summary, located),
            high: this.weatherService.formatTemperature(day.high),
            low: this.weatherService.formatTemperature(day.low)
        } : null;
    });

    public toggleForecast() {
        this.sidebarService.toggle("weather");
    }
}
