using System;

namespace IsraelHiking.Common.Api;

/// <summary>
/// The weather expected over a day, in the time zone the forecast was asked for
/// </summary>
public class WeatherForecastDay
{
    /// <summary>
    /// The day
    /// </summary>
    public DateOnly Date { get; set; }

    /// <summary>
    /// The weather of the day as a whole, which a provider with no daily forecast takes from the hours around noon
    /// </summary>
    public WeatherCondition Condition { get; set; }

    /// <summary>
    /// The lowest temperature of the day, in degrees Celsius
    /// </summary>
    public double TemperatureMin { get; set; }

    /// <summary>
    /// The highest temperature of the day, in degrees Celsius
    /// </summary>
    public double TemperatureMax { get; set; }

    /// <summary>
    /// The periods of the day, hourly at first and longer later on, which do not overlap
    /// </summary>
    public WeatherForecastPeriod[] Periods { get; set; }
}
