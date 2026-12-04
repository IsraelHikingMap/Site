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
    /// <remarks>Returns the forecast of the coming days at a location.</remarks>
    /// <param name="lat">The location's latitude</param>
    /// <param name="lon">The location's longitude</param>
    /// <returns>The forecast, crediting the provider it comes from</returns>
    [HttpGet]
    public Task<WeatherForecast> GetForecast(double lat, double lon)
    {
        var latitude = Math.Round(lat, 2);
        var longitude = Math.Round(lon, 2);
        return memoryCache.GetOrCreateAsync($"weather-{latitude}-{longitude}", entry =>
        {
            entry.AbsoluteExpirationRelativeToNow = FORECAST_CACHE_DURATION;
            return weatherGateway.GetForecast(latitude, longitude);
        });
    }
}
