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

/** A radar image of the whole world at one time, in seconds since the epoch, as the radar server lists it */
export type WeatherMapsFrame = {
    time: number;
    path: string;
};

/**
 * The radar frames mapeak's radar server (LibreWXR) lists in RainViewer's weather maps format, a frame a minute up to the
 * newest data of any region, and the host their tiles are served from
 */
export type WeatherMaps = {
    host: string;
    radar: {
        past: WeatherMapsFrame[];
    };
};

/**
 * The latest radar scan of the region that draws the rain at a point. Each region scans and publishes at its own pace, so
 * this is where the frames of the area in view end, while the frames listed after it still wait for its next scan.
 */
export type RadarLatest = {
    region: string;
    time: number;
};
