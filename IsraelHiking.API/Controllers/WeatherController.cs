using System;
using System.Threading.Tasks;
using IsraelHiking.Common.Api;
using IsraelHiking.DataAccessInterfaces;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;

namespace IsraelHiking.API.Controllers;

/// <summary>
/// This controller serves the weather forecast
/// </summary>
/// <remarks>
/// A forecast is kept for its location rounded to about a kilometer, which is finer than the provider's grid, so
/// that the users looking at the same area share a single request to the provider.
/// </remarks>
[Route("api/[controller]")]
[ApiController]
public class WeatherController(IWeatherGateway weatherGateway, IMemoryCache memoryCache) : ControllerBase
{
    /// <summary>
    /// How long a forecast is reused, about as long as the provider asks its clients to keep one.
    /// </summary>
    private static readonly TimeSpan FORECAST_CACHE_DURATION = TimeSpan.FromMinutes(30);

    /// <summary>
    /// Get the weather forecast
    /// </summary>
    /// <remarks>Returns the forecast of the coming days at a location, divided into the days of the given time zone.</remarks>
    /// <param name="lat">The location's latitude</param>
    /// <param name="lon">The location's longitude</param>
    /// <param name="timeZone">The IANA time zone of the client, such as "Asia/Jerusalem"</param>
    /// <returns>The forecast, crediting the provider it comes from</returns>
    [HttpGet]
    public async Task<ActionResult<WeatherForecast>> GetForecast(double lat, double lon, string timeZone)
    {
        if (!TimeZoneInfo.TryFindSystemTimeZoneById(timeZone ?? string.Empty, out var zone))
        {
            return BadRequest($"Unknown time zone: {timeZone}");
        }
        var latitude = Math.Round(lat, 2);
        var longitude = Math.Round(lon, 2);
        return await memoryCache.GetOrCreateAsync($"weather-{latitude}-{longitude}-{zone.Id}", entry =>
        {
            entry.AbsoluteExpirationRelativeToNow = FORECAST_CACHE_DURATION;
            return weatherGateway.GetForecast(latitude, longitude, zone);
        });
    }
}
