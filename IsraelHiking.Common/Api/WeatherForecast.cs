namespace IsraelHiking.Common.Api;

/// <summary>
/// The weather forecast of a location, and the provider it comes from
/// </summary>
/// <remarks>
/// The client credits the provider named here, as the licenses of the weather providers require, so a forecast can
/// come from a different provider without any change to the client.
/// </remarks>
public class WeatherForecast
{
    /// <summary>
    /// The name of the provider the forecast comes from
    /// </summary>
    public string Source { get; set; }

    /// <summary>
    /// The provider's site, which its credit links to
    /// </summary>
    public string SourceUrl { get; set; }

    /// <summary>
    /// The coming days, today first
    /// </summary>
    public WeatherForecastDay[] Days { get; set; }
}
