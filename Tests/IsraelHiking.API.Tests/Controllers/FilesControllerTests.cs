using System;
using IsraelHiking.API.Controllers;
using IsraelHiking.API.Converters;
using IsraelHiking.API.Converters.ConverterFlows;
using IsraelHiking.API.Executors;
using IsraelHiking.API.Gpx;
using IsraelHiking.API.Services;
using IsraelHiking.Common;
using IsraelHiking.Common.Api;
using IsraelHiking.Common.Configuration;
using IsraelHiking.Common.DataContainer;
using IsraelHiking.DataAccessInterfaces;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using NSubstitute;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using Microsoft.Extensions.Logging;
using NSubstitute.ExceptionExtensions;

namespace IsraelHiking.API.Tests.Controllers;

[TestClass]
public class FilesControllerTests
{
    private FilesController _controller;

    private IGpsBabelGateway _gpsBabelGateway;
    private IRemoteFileFetcherGateway _remoteFileFetcherGateway;
    private IDataContainerConverterService _dataContainerConverterService;
    private IGpxDataContainerConverter _gpxDataContainerConverter;
    private IOfflineFilesService _offlineFilesService;
    private IReceiptValidationGateway _receiptValidationGateway;
    private NonPublicConfigurationData _nonPublicConfigurationData;

    private const string GPX_DATA = @"<?xml version='1.0' encoding='UTF-8' standalone='no' ?>
            <gpx xmlns='http://www.topografix.com/GPX/1/1' xmlns:xsi='http://www.w3.org/2001/XMLSchema-instance' xsi:schemaLocation='http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd' version='1.1' creator='IsraelHikingMap'>
            <wpt lat='31.85073184447357' lon='34.964332580566406'>
                <name>title</name>
            </wpt>
            <trk>
                <name>Route 1</name>
                <trkseg>
                    <trkpt lat='31.841402444946397' lon='34.96433406040586'><ele>167</ele></trkpt>
                    <trkpt lat='31.8414' lon='34.964336'><ele>167.5</ele></trkpt>
                    <trkpt lat='31.84205' lon='34.965344'><ele>161</ele></trkpt>
                    <trkpt lat='31.842161' lon='34.965611'><ele>161</ele></trkpt>
                    <trkpt lat='31.842175' lon='34.965707'><ele>161</ele></trkpt>
                    <trkpt lat='31.842176' lon='34.965708'></trkpt>
                </trkseg>
            </trk>
            </gpx>";

    [TestInitialize]
    public void TestInitialize()
    {
        _gpsBabelGateway = Substitute.For<IGpsBabelGateway>();
        _remoteFileFetcherGateway = Substitute.For<IRemoteFileFetcherGateway>();
        _gpxDataContainerConverter = new GpxDataContainerConverter();
        var optionsProvider = Substitute.For<IOptions<ConfigurationData>>();
        optionsProvider.Value.Returns(new ConfigurationData());
        _dataContainerConverterService = new DataContainerConverterService(_gpsBabelGateway, _gpxDataContainerConverter, new RouteDataSplitterService(new ItmWgs84MathTransformFactory(), optionsProvider), Array.Empty<IConverterFlowItem>());
        _offlineFilesService = Substitute.For<IOfflineFilesService>();
        _receiptValidationGateway = Substitute.For<IReceiptValidationGateway>();
        var nonPublicOptions = Substitute.For<IOptions<NonPublicConfigurationData>>();
        _nonPublicConfigurationData = new NonPublicConfigurationData { SherlockWebhookSecret = "secret" };
        nonPublicOptions.Value.Returns(_nonPublicConfigurationData);
        _controller = new FilesController(_remoteFileFetcherGateway, _dataContainerConverterService, _offlineFilesService, _receiptValidationGateway, nonPublicOptions, Substitute.For<ILogger>());
    }

    [TestMethod]
    public void GetRemoteFile_ConvertKmlToGeoJson_ShouldReturnOnePointAndOneLineString()
    {
        var url = "someUrl";
        byte[] bytes = Encoding.ASCII.GetBytes(GPX_DATA);
        _remoteFileFetcherGateway.GetFileContent(url).Returns(new RemoteFileFetcherGatewayResponse { Content = bytes, FileName = "file.KML" });
        _gpsBabelGateway.ConvertFileFromat(bytes, Arg.Is<string>(x => x.Contains("kml")), Arg.Is<string>(x => x.Contains("gpx"))).Returns(bytes);
        _controller.SetupIdentity();

        var dataContainer = _controller.GetRemoteFile(url).Result;

        Assert.AreEqual(1, dataContainer.Routes.Count);
        Assert.AreEqual(1, dataContainer.Routes.First().Markers.Count);
    }

    [TestMethod]
    public void PostConvertFile_InvalidFileFormat_ShouldReturnBadRequest()
    {
        var result = _controller.PostConvertFile("42", new DataContainerPoco()).Result as BadRequestObjectResult;

        Assert.IsNotNull(result);
    }

    [TestMethod]
    public void PostConvertFile_ConvertToGpx_ShouldReturnByteArray()
    {
        var dataContainer = new DataContainerPoco
        {
            Routes =
            [
                new RouteData
                {
                    Markers =
                    [
                        new MarkerData
                        {
                            Latlng = new LatLng { Lat = 10, Lng = 10 },
                            Title = "title"
                        }
                    ],
                    Segments = [new RouteSegmentData { Latlngs = [new LatLngTime()] }]
                }
            ]
        };
        var expectedGpx = _gpxDataContainerConverter.ToGpx(dataContainer);

        var result = _controller.PostConvertFile("gpx", dataContainer).Result as OkObjectResult;

        Assert.IsNotNull(result);
        CollectionAssert.AreEqual(expectedGpx.ToBytes(), result.Value as byte[]);
    }

    [TestMethod]
    public void PostOpenFile_NoFile_ShouldReturnBadRequest()
    {
        var results = _controller.PostOpenFile(null).Result as BadRequestResult;

        Assert.IsNotNull(results);
    }

    [TestMethod]
    public void PostOpenFile_FileWithBadExtension_ShouldReturnBadRequest()
    {
        var file = Substitute.For<IFormFile>();
        file.FileName.Returns("someFile.nope!");

        var results = _controller.PostOpenFile(file).Result as BadRequestResult;

        Assert.IsNotNull(results);
    }

    [TestMethod]
    public void PostOpenFile_GpxFile_ShouldReturnDataContainerAndUpdateElevation()
    {
        var file = Substitute.For<IFormFile>();
        file.FileName.Returns("someFile.gpx");
        file.When(f => f.CopyToAsync(Arg.Any<MemoryStream>())).Do(x => (x[0] as MemoryStream)?.Write(Encoding.ASCII.GetBytes(GPX_DATA), 0, Encoding.ASCII.GetBytes(GPX_DATA).Length));

        var results = _controller.PostOpenFile(file).Result as OkObjectResult;
        Assert.IsNotNull(results);
        var dataContainer = results.Value as DataContainerPoco;

        Assert.IsNotNull(dataContainer);
        Assert.AreEqual(1, dataContainer.Routes.Count);
        Assert.AreEqual(1, dataContainer.Routes.First().Segments.Count);
        Assert.AreEqual(6, dataContainer.Routes.First().Segments.First().Latlngs.Count);
        Assert.AreEqual(1, dataContainer.Routes.First().Markers.Count);
        Assert.IsTrue(dataContainer.Routes.SelectMany(r => r.Segments.SelectMany(s => s.Latlngs)).All(l => l.Alt != 0));
    }

    [TestMethod]
    public void GetOfflineFiles_NotEntitled_ShouldGetForbid()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(false);

        var results = _controller.GetOfflineFiles(DateTime.Now, 0, 0).Result as ForbidResult;

        Assert.IsNotNull(results);
    }

    [TestMethod]
    public void GetOfflineFiles_CommunicationIssue_ShouldGetServerError()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Throws(new Exception("some text"));

        Assert.ThrowsExactly<AggregateException>(() => _controller.GetOfflineFiles(DateTime.Now, 0, 0).Result);
    }

    [TestMethod]
    public void GetOfflineAreas_ShouldServeTheAreasFile()
    {
        var content = new MemoryStream();
        _offlineFilesService.GetAreasContent().Returns(content);

        var results = _controller.GetOfflineAreas() as FileStreamResult;

        Assert.IsNotNull(results);
        Assert.AreSame(content, results.FileStream);
        Assert.AreEqual("application/json", results.ContentType);
    }

    [TestMethod]
    public void GetOfflineFiles_ShouldGetTheList()
    {
        _controller.SetupIdentity();
        var dict = new Dictionary<string, DateTime>();
        _offlineFilesService.GetUpdatedFilesList(Arg.Any<DateTime>(), 1, 2, Arg.Any<bool>())
            .Returns(dict);
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);

        var results = _controller.GetOfflineFiles(DateTime.Now, 1, 2).Result as OkObjectResult;

        Assert.IsNotNull(results);
        var resultDict = results.Value as Dictionary<string, DateTime>;
        Assert.IsNotNull(resultDict);
        Assert.AreEqual(dict.Count, resultDict.Count);
    }

    [TestMethod]
    public void GetOfflineFiles_OldClient_ShouldNotAskForTheRoutingTile()
    {
        _controller.SetupIdentity();
        _offlineFilesService.GetUpdatedFilesList(Arg.Any<DateTime>(), 1, 2, Arg.Any<bool>())
            .Returns(new Dictionary<string, DateTime>());
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);

        _ = _controller.GetOfflineFiles(DateTime.Now, 1, 2).Result;

        _offlineFilesService.Received(1).GetUpdatedFilesList(Arg.Any<DateTime>(), 1, 2, false);
    }

    [TestMethod]
    public void GetOfflineFiles_ClientAsksForTheRoutingTile_ShouldPassItOn()
    {
        _controller.SetupIdentity();
        _offlineFilesService.GetUpdatedFilesList(Arg.Any<DateTime>(), 1, 2, Arg.Any<bool>())
            .Returns(new Dictionary<string, DateTime>());
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);

        _ = _controller.GetOfflineFiles(DateTime.Now, 1, 2, true).Result;

        _offlineFilesService.Received(1).GetUpdatedFilesList(Arg.Any<DateTime>(), 1, 2, true);
    }

    [TestMethod]
    public void GetOfflineFile_NotEntitled_ShouldNotGetIt()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(false);

        var results = _controller.GetOfflineFile("file", 1, 2).Result as ForbidResult;

        Assert.IsNotNull(results);
    }

    [TestMethod]
    public void GetOfflineFile_ShouldGetIt()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);
        _offlineFilesService.GetFileContent("file", null, null).Returns(((Stream)new MemoryStream(), (long?)10));

        var results = _controller.GetOfflineFile("file", null, null).Result as FileResult;

        Assert.IsNotNull(results);
        Assert.AreEqual(10, _controller.Response.ContentLength);
    }

    [TestMethod]
    public void GetOfflineFile_FileInsideFolder_ShouldGetIt()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);
        _offlineFilesService.GetFileContent("file.extension", 1, 2).Returns(((Stream)new MemoryStream(), (long?)null));

        var results = _controller.GetOfflineFile("file.extension", 1, 2).Result as FileResult;

        Assert.IsNotNull(results);
    }

    [TestMethod]
    public void IsSubscribed_ShouldGetIt()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);

        var results = _controller.IsSubscribed().Result;

        Assert.IsTrue(results);
    }

    [TestMethod]
    public void GetOfflineFilesForArea_NotEntitled_ShouldGetForbid()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(false);

        Assert.IsInstanceOfType<ForbidResult>(_controller.GetOfflineFilesForArea("area", DateTime.Now).Result);
    }

    [TestMethod]
    public void GetOfflineFilesForArea_AreaThatIsNotOffered_ShouldGetNotFound()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);
        _offlineFilesService.GetUpdatedFilesListForArea("area", Arg.Any<DateTime>()).Returns((Dictionary<string, DateTime>)null);

        Assert.IsInstanceOfType<NotFoundResult>(_controller.GetOfflineFilesForArea("area", DateTime.Now).Result);
    }

    [TestMethod]
    public void GetOfflineFilesForArea_ShouldGetTheList()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);
        var files = new Dictionary<string, DateTime>();
        _offlineFilesService.GetUpdatedFilesListForArea("area", Arg.Any<DateTime>()).Returns(files);

        var results = _controller.GetOfflineFilesForArea("area", DateTime.Now).Result as OkObjectResult;

        Assert.IsNotNull(results);
        Assert.AreSame(files, results.Value);
    }

    [TestMethod]
    public void GetOfflineFileForArea_NotEntitled_ShouldGetForbid()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(false);

        Assert.IsInstanceOfType<ForbidResult>(_controller.GetOfflineFileForArea("area", "file").Result);
    }

    [TestMethod]
    public void GetOfflineFileForArea_UnknownFile_ShouldGetNotFound()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);
        _offlineFilesService.GetFileContentForArea("area", "file").Returns(((Stream Content, long? Length)?)null);

        Assert.IsInstanceOfType<NotFoundResult>(_controller.GetOfflineFileForArea("area", "file").Result);
    }

    [TestMethod]
    public void GetOfflineFileForArea_ShouldServeTheFile()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);
        var content = new MemoryStream();
        _offlineFilesService.GetFileContentForArea("area", "file").Returns((content, (long?)42));

        var results = _controller.GetOfflineFileForArea("area", "file").Result as FileStreamResult;

        Assert.IsNotNull(results);
        Assert.AreSame(content, results.FileStream);
        Assert.AreEqual(42, _controller.Response.ContentLength);
        Assert.IsFalse(_controller.Response.Headers.ContainsKey("X-Uncompressed-Length"));
    }

    [TestMethod]
    public void GetOfflineFileForArea_Tar_ShouldServeTheFileWithItsUncompressedLength()
    {
        _controller.SetupIdentity();
        _receiptValidationGateway.IsEntitled(Arg.Any<string>()).Returns(true);
        var content = new MemoryStream();
        _offlineFilesService.GetFileContentForArea("area", "valhalla+area.tar").Returns((content, (long?)42));

        var results = _controller.GetOfflineFileForArea("area", "valhalla+area.tar").Result as FileStreamResult;

        Assert.IsNotNull(results);
        Assert.AreEqual(42, _controller.Response.ContentLength);
        Assert.AreEqual("42", _controller.Response.Headers["X-Uncompressed-Length"].ToString());
    }

    private void SetupSherlockRequest(string body, string signature)
    {
        var httpContext = new DefaultHttpContext();
        httpContext.Request.Body = new MemoryStream(Encoding.UTF8.GetBytes(body));
        httpContext.Request.Headers["X-Sherlock-Signature"] = signature;
        _controller.ControllerContext = new ControllerContext { HttpContext = httpContext };
    }

    private string SignSherlockBody(string body)
    {
        var digest = System.Security.Cryptography.HMACSHA256.HashData(Encoding.UTF8.GetBytes(_nonPublicConfigurationData.SherlockWebhookSecret), Encoding.UTF8.GetBytes(body));
        return "sha256=" + Convert.ToHexStringLower(digest);
    }

    [TestMethod]
    public void PostSubscribe_InvalidSignature_ShouldReturnUnauthorized()
    {
        SetupSherlockRequest("{\"user_id\":\"42\",\"kind\":\"grant\"}", "sha256=0000");

        Assert.IsInstanceOfType<UnauthorizedResult>(_controller.PostSubscribe().Result);
        _receiptValidationGateway.DidNotReceive().GrantMonth(Arg.Any<string>());
    }

    [TestMethod]
    public void PostSubscribe_MissingSignature_ShouldReturnUnauthorized()
    {
        SetupSherlockRequest("{\"user_id\":\"42\",\"kind\":\"grant\"}", null);

        Assert.IsInstanceOfType<UnauthorizedResult>(_controller.PostSubscribe().Result);
    }

    [TestMethod]
    public void PostSubscribe_Grant_ShouldGrantMonth()
    {
        var body = "{\"user_id\":\"42\",\"kind\":\"grant\"}";
        SetupSherlockRequest(body, SignSherlockBody(body));
        _receiptValidationGateway.IsEntitled("42").Returns(false);

        Assert.IsInstanceOfType<OkResult>(_controller.PostSubscribe().Result);
        _receiptValidationGateway.Received(1).GrantMonth("42");
    }

    [TestMethod]
    public void PostSubscribe_GrantForEntitledUser_ShouldNotGrantAgain()
    {
        var body = "{\"user_id\":\"42\",\"kind\":\"grant\"}";
        SetupSherlockRequest(body, SignSherlockBody(body));
        _receiptValidationGateway.IsEntitled("42").Returns(true);

        Assert.IsInstanceOfType<OkResult>(_controller.PostSubscribe().Result);
        _receiptValidationGateway.DidNotReceive().GrantMonth(Arg.Any<string>());
    }

    [TestMethod]
    public void PostSubscribe_Revoke_ShouldDoNothing()
    {
        var body = "{\"user_id\":\"42\",\"kind\":\"revoke\"}";
        SetupSherlockRequest(body, SignSherlockBody(body));

        Assert.IsInstanceOfType<OkResult>(_controller.PostSubscribe().Result);
        _receiptValidationGateway.DidNotReceive().GrantMonth(Arg.Any<string>());
    }
}
