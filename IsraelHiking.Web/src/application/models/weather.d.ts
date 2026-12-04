export type WeatherCondition = "clear" | "partly-cloudy" | "cloudy" | "fog" | "light-rain" | "rain" | "heavy-rain" | "sleet" |
    "light-snow" | "snow" | "heavy-snow" | "thunderstorm";

/** The weather expected at a location over a period of a few hours, in degrees Celsius */
export type WeatherForecastPeriod = {
    start: string;
    hours: number;
    condition: WeatherCondition;
    temperature: number;
    temperatureMin: number;
    temperatureMax: number;
};

/** The weather forecast of a location, and the provider it comes from, which has to be credited */
export type WeatherForecast = {
    source: string;
    sourceUrl: string;
    periods: WeatherForecastPeriod[];
};
