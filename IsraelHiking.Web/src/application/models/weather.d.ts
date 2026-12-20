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
export type RadarFrame = {
    time: number;
    path: string;
};

/**
 * The radar frames mapeak's radar server (LibreWXR) lists in RainViewer's weather maps format, a frame a minute up to the
 * newest data of any region and then its forecast, and the host their tiles are served from
 */
export type RadarFrames = {
    host: string;
    radar: {
        past: RadarFrame[];
        nowcast: RadarFrame[];
    };
};

/**
 * When the radar last saw the rain around a point change, and the region whose radar draws it there. Each region scans and
 * publishes at its own pace, so this is where the frames of the area in view end - the frames listed after it would only
 * repeat it.
 */
export type LatestRadarScan = {
    region: string;
    time: number;
};

/**
 * The 10 m wind of the current hour, as the radar server (LibreWXR) publishes it from ECMWF's forecast: a PNG at `path`
 * with `width` x `height` points every `resolution` degrees from `west` and `north`, holding the eastward wind (u) in its
 * red channel and the northward wind (v) in its green one, both mapped from `min`..`max` m/s to 0..255.
 */
/** The wind levels the radar server publishes, by ECMWF's names: near the ground, and about 3 km up where it moves the rain clouds */
export type WindLevel = "10m" | "700hPa";

export type WindData = {
    time: number;
    run: number;
    width: number;
    height: number;
    west: number;
    north: number;
    resolution: number;
    min: number;
    max: number;
    host: string;
    levels: Record<WindLevel, string>;
};
