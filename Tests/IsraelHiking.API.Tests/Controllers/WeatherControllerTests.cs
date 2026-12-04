using System;
using IsraelHiking.API.Controllers;
using IsraelHiking.Common.Api;
using IsraelHiking.DataAccessInterfaces;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using NSubstitute;

namespace IsraelHiking.API.Tests.Controllers;

[TestClass]
public class WeatherControllerTests
{
    private WeatherController _controller;
    private IWeatherGateway _weatherGateway;

    [TestInitialize]
    public void TestInitialize()
    {
        _weatherGateway = Substitute.For<IWeatherGateway>();
        _controller = new WeatherController(_weatherGateway, new MemoryCache(new MemoryCacheOptions()));
    }

    [TestMethod]
    public void GetForecast_ShouldGetTheForecastOfTheRoundedLocation()
    {
        _weatherGateway.GetForecast(32.12, 35.13, Arg.Is<TimeZoneInfo>(zone => zone.Id == "Asia/Jerusalem"))
            .Returns(new WeatherForecast { Days = [new WeatherForecastDay()] });

        var results = _controller.GetForecast(32.1234, 35.1299, "Asia/Jerusalem").Result.Value;

        Assert.HasCount(1, results.Days);
    }

    [TestMethod]
    public void GetForecast_UnknownTimeZone_ShouldGetBadRequest()
    {
        var results = _controller.GetForecast(32.1, 35.1, "Middle/Earth").Result.Result as BadRequestObjectResult;

        Assert.IsNotNull(results);
    }

    [TestMethod]
    public void GetForecast_TwoNearbyLocations_ShouldOnlyGetTheForecastOnce()
    {
        _weatherGateway.GetForecast(Arg.Any<double>(), Arg.Any<double>(), Arg.Any<TimeZoneInfo>())
            .Returns(new WeatherForecast { Days = [] });

        _ = _controller.GetForecast(32.121, 35.131, "Asia/Jerusalem").Result;
        _ = _controller.GetForecast(32.122, 35.132, "Asia/Jerusalem").Result;

        _weatherGateway.Received(1).GetForecast(Arg.Any<double>(), Arg.Any<double>(), Arg.Any<TimeZoneInfo>());
    }
}
