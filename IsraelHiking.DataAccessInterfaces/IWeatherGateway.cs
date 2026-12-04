using System;
using System.Threading.Tasks;
using IsraelHiking.Common.Api;

namespace IsraelHiking.DataAccessInterfaces;

/// <summary>
/// Fetches the weather forecast of a location from a weather provider
/// </summary>
/// <remarks>
/// Each provider has its own gateway, which maps the provider's forecast onto <see cref="WeatherForecast"/>, so the
/// server can choose the provider - a better one for a subscribed user, say - without the client knowing.
/// </remarks>
public interface IWeatherGateway
{
    /// <summary>
    /// Gets the forecast of the coming days at a location
    /// </summary>
    /// <param name="latitude">The location's latitude</param>
    /// <param name="longitude">The location's longitude</param>
    /// <param name="timeZone">The time zone whose midnights divide the forecast into days</param>
    /// <returns>The forecast, crediting the provider it comes from</returns>
    Task<WeatherForecast> GetForecast(double latitude, double longitude, TimeZoneInfo timeZone);
}
