using System.Text.Json.Serialization;

namespace IsraelHiking.Common.Api;

/// <summary>
/// The weather expected over a period, as the conditions the common weather providers all tell apart - MET Norway, the
/// WMO codes of Open-Meteo, OpenWeather, Google, Apple WeatherKit and Tomorrow.io.
/// </summary>
/// <remarks>
/// What only some of them distinguish - drizzle, showers, freezing rain, ice pellets, hail, mostly clear or mostly
/// cloudy skies - is folded into the nearest condition here, so any of them can be mapped onto it. Whether it is day or
/// night is not a condition, as with all of them - the client works it out from the time and the place.
/// </remarks>
[JsonConverter(typeof(JsonStringEnumConverter<WeatherCondition>))]
public enum WeatherCondition
{
    [JsonStringEnumMemberName("clear")]
    Clear,
    [JsonStringEnumMemberName("partly-cloudy")]
    PartlyCloudy,
    [JsonStringEnumMemberName("cloudy")]
    Cloudy,
    [JsonStringEnumMemberName("fog")]
    Fog,
    [JsonStringEnumMemberName("light-rain")]
    LightRain,
    [JsonStringEnumMemberName("rain")]
    Rain,
    [JsonStringEnumMemberName("heavy-rain")]
    HeavyRain,
    [JsonStringEnumMemberName("sleet")]
    Sleet,
    [JsonStringEnumMemberName("light-snow")]
    LightSnow,
    [JsonStringEnumMemberName("snow")]
    Snow,
    [JsonStringEnumMemberName("heavy-snow")]
    HeavySnow,
    [JsonStringEnumMemberName("thunderstorm")]
    Thunderstorm
}
