using IsraelHiking.API.Controllers;
using IsraelHiking.Common.Api;
using IsraelHiking.DataAccessInterfaces;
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
        _weatherGateway.GetForecast(32.12, 35.13).Returns(new WeatherForecast { Periods = [new WeatherForecastPeriod { Hours = 6 }] });

        var results = _controller.GetForecast(32.1234, 35.1299).Result;

        Assert.HasCount(1, results.Periods);
    }

    [TestMethod]
    public void GetForecast_TwoNearbyLocations_ShouldOnlyGetTheForecastOnce()
    {
        _weatherGateway.GetForecast(Arg.Any<double>(), Arg.Any<double>()).Returns(new WeatherForecast { Periods = [new WeatherForecastPeriod()] });

        _ = _controller.GetForecast(32.121, 35.131).Result;
        _ = _controller.GetForecast(32.122, 35.132).Result;

        _weatherGateway.Received(1).GetForecast(Arg.Any<double>(), Arg.Any<double>());
    }
}
