using System;

namespace IsraelHiking.Common.Api;

/// <summary>
/// The weather expected at a location over a period of a few hours
/// </summary>
public class WeatherForecastPeriod
{
    /// <summary>
    /// When the period starts, in UTC
    /// </summary>
    public DateTime Start { get; set; }

    /// <summary>
    /// How many hours the period lasts
    /// </summary>
    public int Hours { get; set; }

    /// <summary>
    /// The weather expected over the period
    /// </summary>
    public WeatherCondition Condition { get; set; }

    /// <summary>
    /// The temperature when the period starts, in degrees Celsius
    /// </summary>
    public double Temperature { get; set; }

    /// <summary>
    /// The lowest temperature during the period, in degrees Celsius
    /// </summary>
    public double TemperatureMin { get; set; }

    /// <summary>
    /// The highest temperature during the period, in degrees Celsius
    /// </summary>
    public double TemperatureMax { get; set; }
}
