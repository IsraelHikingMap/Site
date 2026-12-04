using System.Net.Http;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using NSubstitute;

namespace IsraelHiking.DataAccess.Tests;

[TestClass]
public class MetNorwayWeatherGatewayTests
{
    private MetNorwayWeatherGateway _gateway;

    [TestInitialize]
    public void TestInitialize()
    {
        var factory = Substitute.For<IHttpClientFactory>();
        factory.CreateClient().Returns(new HttpClient());
        _gateway = new MetNorwayWeatherGateway(factory);
    }

    [TestMethod]
    [Ignore]
    public void GetForecast_ShouldGetTheForecast()
    {
        var forecast = _gateway.GetForecast(32.7, 35.12).Result;

        Assert.IsNotEmpty(forecast.Periods);
    }
}
