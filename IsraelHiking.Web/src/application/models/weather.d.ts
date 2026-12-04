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

/** The weather expected over a day of the time zone the forecast was asked for, such as "2026-12-05" */
export type WeatherForecastDay = {
    date: string;
    condition: WeatherCondition;
    temperatureMin: number;
    temperatureMax: number;
    periods: WeatherForecastPeriod[];
};

/** The weather forecast of a location, and the provider it comes from, which has to be credited */
export type WeatherForecast = {
    latitude: number;
    longitude: number;
    source: string;
    sourceUrl: string;
    days: WeatherForecastDay[];
};
