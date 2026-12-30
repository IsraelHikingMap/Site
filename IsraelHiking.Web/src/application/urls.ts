import { environment } from "../environments/environment";

export class Urls {
    public static readonly baseAddress = environment.baseAddress;
    public static readonly baseTilesAddress = environment.baseTilesAddress;
    /** Read through the slice protocol, which falls back to the offline files */
    public static readonly globalPointsTiles = Urls.baseTilesAddress.replace("https://", "slice://") + "/vector/data/global_points/{z}/{x}/{y}.mvt";
    public static readonly apiBase = environment.baseApiAddress;
    public static readonly emptyAuthHtml = Urls.baseAddress + "/empty-for-oauth.html";
    public static readonly deviceAuthHtml = Urls.baseAddress + "/device-oauth.html";
    public static readonly mapeakAuthUrl = "mapeak://oauth_callback/";
    public static readonly translations = "translations/";
    public static readonly health = Urls.apiBase + "health/";
    public static readonly routing = Urls.apiBase + "routing";
    public static readonly files = Urls.apiBase + "files";
    public static readonly openFile = Urls.files + "/open";
    public static readonly offlineFiles = Urls.files + "/offline";
    public static readonly offlineAreas = Urls.offlineFiles + "/areas";
    public static readonly offlineArea = Urls.offlineFiles + "/area";
    public static readonly subscribed = Urls.files + "/subscribed";
    public static readonly weather = Urls.apiBase + "weather";
    public static readonly radarFrames = Urls.baseAddress + "/radar/public/weather-maps.json";
    public static readonly latestRadarScan = Urls.baseAddress + "/radar/v2/radar/latest";
    public static readonly wind = Urls.baseAddress + "/radar/v2/wind.json";
    /** The radar server's list of the services its data comes from, with the credit each of them requires */
    public static readonly radarDataSources = "https://github.com/Mapeak-com/LibreWXR/tree/mapeak#data-sources";
    public static readonly search = Urls.apiBase + "search/";
    public static readonly missingParts = Urls.apiBase + "osm/";
    public static readonly uploadDataContainer = Urls.apiBase + "osm/trace/route/";
    public static readonly traceAsDataContainer = Urls.apiBase + "osm/trace/";
    public static readonly tracePicture = Urls.apiBase + "osm/trace/";
    public static readonly poi = Urls.apiBase + "points/";
    public static readonly poiClosest = Urls.poi + "closest/";
    public static readonly poiUpdates = Urls.poi + "updates/";
    public static readonly poiSimple = Urls.poi + "simple/";

    public static readonly urls = Urls.apiBase + "urls/";
    public static readonly userLayers = Urls.apiBase + "userLayers/";
    public static readonly permissions = Urls.apiBase + "user/permissions";

    public static readonly osmApi = "https://api.openstreetmap.org/api/0.6/";
    public static readonly osmUser = Urls.osmApi + "user/";
    public static readonly osmUserDetails = Urls.osmUser + "details.json";
    public static readonly osmGpx = Urls.osmApi + "gpx";
    public static readonly osmGpxFiles = Urls.osmUser + "gpx_files.json";
    public static readonly osmBase = "https://www.openstreetmap.org";
    public static readonly osmAuth = Urls.osmBase + "/oauth2";

    public static readonly satelliteTiles = "https://mapeak.com/api/satellite/";
    public static readonly overpassApi = "https://mapeak.com/api/interpreter";
    public static readonly userImages = "https://images.mapeak.com";

    public static readonly panoramaxApi = "https://api.panoramax.xyz/api/";
    public static readonly panoramaxPictures = Urls.panoramaxApi + "pictures/";
    public static readonly panoramaxSearch = Urls.panoramaxApi + "search";
    public static readonly panoramaxViewer = "https://api.panoramax.xyz/";

    public static readonly inature = "https://inature.info";
    public static readonly inatureApi = Urls.inature + "/w/api.php";

    public static readonly jeepologThread = "https://www.jeepolog.com/forums/showthread.php/";

    public static readonly wikidata = "https://www.wikidata.org";
    public static readonly wikidataEntities = Urls.wikidata + "/w/rest.php/wikibase/v1/entities/items/";
    public static readonly wikimediaCommons = "https://commons.wikimedia.org/";

    private static readonly deviceProxyBase = Urls.baseAddress + "/device-proxy";
    public static readonly wahooAuthorize = "https://api.wahooligan.com/oauth/authorize";
    public static readonly wahooToken = Urls.deviceProxyBase + "/wahoo/oauth/token";
    public static readonly wahooRoutes = Urls.deviceProxyBase + "/wahoo/v1/routes";
    public static readonly garminAuthorize = "https://connect.garmin.com/oauth2Confirm";
    public static readonly garminCallback = Urls.apiBase + "garmin/callback";
    public static readonly garminToken = Urls.apiBase + "garmin/token";
    public static readonly garminCourses = Urls.deviceProxyBase + "/garmin/training-api/courses/v1/course";
    public static readonly garminRegistration = Urls.deviceProxyBase + "/garmin/partner-gateway/rest/user/registration";

    public static readonly webgl2Test = "https://get.webgl.org/webgl2/";
    public static readonly facebook = "https://www.facebook.com/sharer/sharer.php?u=";
    public static readonly waze = "https://www.waze.com/ul?navigate=yes&zoom=17&ll=";
    public static readonly googleMaps = "https://www.google.com/maps/search/?api=1&query=";
    public static readonly tranlation = Urls.apiBase + "translation/translate";

    public static readonly HIKING_STYLE_ADDRESS = "https://mapeak.com/styles/mapeak-hike.json";
    public static readonly MTB_STYLE_ADDRESS = "https://mapeak.com/styles/mapeak-bike.json";
    public static readonly HEATMAP_STYLE_ADDRESS = "https://mapeak.com/styles/mapeak-traces.json";
    public static readonly SATELLITE_STYLE_ADDRESS = "https://mapeak.com/styles/mapeak-satellite.json";

    public static readonly ANDROID_APP_URL = "https://play.google.com/store/apps/details?id=com.mapeak";
    public static readonly IOS_APP_ID = "6751947875";
    public static readonly IOS_APP_URL = `https://apps.apple.com/us/app/mapeak/id${Urls.IOS_APP_ID}`;

    /**
     * Tells whether an address belongs to our own API, as opposed to a third party service that is only
     * proxied through our domain. Only our own API gets our token and client headers - a third party
     * service answers the CORS preflight the app makes with the headers it knows alone, and the browser
     * then blocks the request. It also has no business seeing the user's OSM token.
     */
    public static isOwnApiAddress(url: string): boolean {
        return url.includes(Urls.apiBase) && !url.startsWith(Urls.tranlation);
    }
}
