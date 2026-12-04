using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net.Http;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using IsraelHiking.Common;
using IsraelHiking.Common.Api;
using IsraelHiking.DataAccessInterfaces;

namespace IsraelHiking.DataAccess;

/// <inheritdoc/>
/// <remarks>
/// Uses MET Norway's Locationforecast, see https://api.met.no/weatherapi/locationforecast/2.0/documentation.
/// It is free for commercial use as long as MET Norway is credited, and it refuses a request whose user agent
/// does not identify the caller, which a request made by the app can not set.
/// </remarks>
public class MetNorwayWeatherGateway(IHttpClientFactory httpClientFactory) : IWeatherGateway
{
    private const string FORECAST_ADDRESS = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
    private const string SOURCE = "MET Norway";
    private const string SOURCE_URL = "https://www.met.no/en";

    /// <summary>
    /// A week, being as far ahead as a trip is usually planned
    /// </summary>
    private const int DAYS = 7;

    private const int NOON = 12;

    private record ForecastTimeStep(DateTime Time, double AirTemperature, JsonNode Next1Hours, JsonNode Next6Hours);

    /// <inheritdoc/>
    public async Task<WeatherForecast> GetForecast(double latitude, double longitude, TimeZoneInfo timeZone)
    {
        var client = httpClientFactory.CreateClient();
        client.DefaultRequestHeaders.UserAgent.ParseAdd(Branding.USER_AGENT);
        var address = string.Create(CultureInfo.InvariantCulture, $"{FORECAST_ADDRESS}?lat={latitude:0.####}&lon={longitude:0.####}");
        var response = JsonNode.Parse(await client.GetStringAsync(address));
        var timeSteps = response["properties"]["timeseries"].AsArray().Select(ToForecastTimeStep).ToArray();
        return new WeatherForecast
        {
            Latitude = latitude,
            Longitude = longitude,
            Source = SOURCE,
            SourceUrl = SOURCE_URL,
            Days = ToDays(ToPeriods(timeSteps), timeZone)
        };
    }

    private static ForecastTimeStep ToForecastTimeStep(JsonNode node)
    {
        var data = node["data"];
        return new ForecastTimeStep(node["time"].GetValue<DateTime>(),
            data["instant"]["details"]["air_temperature"].GetValue<double>(),
            data["next_1_hours"],
            data["next_6_hours"]);
    }

    /// <summary>
    /// Turns the time steps into periods that do not overlap. The forecast is hourly for the first couple of days and in
    /// steps of six hours after that, and an hourly time step has the six hours that follow it as well, so the hour is
    /// used wherever there is one.
    /// </summary>
    private static WeatherForecastPeriod[] ToPeriods(ForecastTimeStep[] timeSteps)
    {
        var periods = new List<WeatherForecastPeriod>();
        var coveredUntil = DateTime.MinValue;
        foreach (var timeStep in timeSteps.Where(step => step.Next1Hours != null || step.Next6Hours != null))
        {
            if (timeStep.Time < coveredUntil)
            {
                continue;
            }
            var hours = timeStep.Next1Hours != null ? 1 : 6;
            var symbol = (timeStep.Next1Hours ?? timeStep.Next6Hours)["summary"]["symbol_code"].GetValue<string>();
            coveredUntil = timeStep.Time.AddHours(hours);
            var temperatures = timeSteps.Where(step => step.Time >= timeStep.Time && step.Time <= coveredUntil)
                .Select(step => step.AirTemperature)
                .ToArray();
            periods.Add(new WeatherForecastPeriod
            {
                Start = timeStep.Time,
                Hours = hours,
                Condition = ToCondition(symbol),
                Temperature = timeStep.AirTemperature,
                TemperatureMin = temperatures.Min(),
                TemperatureMax = temperatures.Max()
            });
        }
        return periods.ToArray();
    }

    /// <summary>
    /// Groups the periods by the day they start on. MET Norway has no daily forecast, so a day takes the weather of the
    /// period around its noon, or of its first period once noon has passed.
    /// </summary>
    private static WeatherForecastDay[] ToDays(WeatherForecastPeriod[] periods, TimeZoneInfo timeZone)
    {
        return periods.GroupBy(period => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(period.Start, timeZone)))
            .Take(DAYS)
            .Select(day => new WeatherForecastDay
            {
                Date = day.Key,
                Condition = (day.FirstOrDefault(period => CoversNoon(period, timeZone)) ?? day.First()).Condition,
                TemperatureMin = day.Min(period => period.TemperatureMin),
                TemperatureMax = day.Max(period => period.TemperatureMax),
                Periods = day.ToArray()
            })
            .ToArray();
    }

    private static bool CoversNoon(WeatherForecastPeriod period, TimeZoneInfo timeZone)
    {
        var startHour = TimeZoneInfo.ConvertTimeFromUtc(period.Start, timeZone).Hour;
        return startHour <= NOON && NOON < startHour + period.Hours;
    }

    /// <summary>
    /// Maps a symbol code, such as "lightrainshowers_day", to a condition. The codes are listed in
    /// https://api.met.no/weatherapi/weathericon/2.0/documentation - showers count as rain or snow of the same intensity,
    /// and the day or night of a code is left out.
    /// </summary>
    private static WeatherCondition ToCondition(string symbol)
    {
        var isLight = symbol.StartsWith("light");
        var isHeavy = symbol.StartsWith("heavy");
        if (symbol.Contains("thunder"))
        {
            return WeatherCondition.Thunderstorm;
        }
        if (symbol.Contains("sleet"))
        {
            return WeatherCondition.Sleet;
        }
        if (symbol.Contains("snow"))
        {
            return isLight ? WeatherCondition.LightSnow : isHeavy ? WeatherCondition.HeavySnow : WeatherCondition.Snow;
        }
        if (symbol.Contains("rain"))
        {
            return isLight ? WeatherCondition.LightRain : isHeavy ? WeatherCondition.HeavyRain : WeatherCondition.Rain;
        }
        return symbol.Split('_')[0] switch
        {
            "clearsky" or "fair" => WeatherCondition.Clear,
            "partlycloudy" => WeatherCondition.PartlyCloudy,
            "fog" => WeatherCondition.Fog,
            _ => WeatherCondition.Cloudy
        };
    }
}
