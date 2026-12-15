import { Urls } from "../urls";
import type { Category, EditableLayer, Language, MutableApplicationState, RouteData, StateWithHistory } from "../models";

export const HIKING_MAP = "Hiking Map";
export const MTB_MAP = "MTB Map";
export const SATELLITE_MAP = "Satellite Map";
export const HIKING_TRAILS = "Hiking Trails";
export const BICYCLE_TRAILS = "Bicycle Trails";
export const OPEN_HEATMAP = "Open Heatmap";
export const POINTS_OF_INTEREST = "Points of Interest";

export const AVAILABLE_LANGUAGES: Language[] = [{
    code: "en-US",
    rtl: false,
    label: "English"
},
{
    code: "ru",
    rtl: false,
    label: "Русский"
},
{
    code: "es",
    rtl: false,
    label: "Español"
},
{
    code: "de",
    rtl: false,
    label: "Deutsch"
},
{
    code: "he",
    rtl: true,
    label: "עברית"
},
{
    code: "ar",
    rtl: true,
    label: "العربية"
}];

export const POINTS_OF_INTEREST_CATEGORIES: Category[] = [{
    color: "#1e80e3",
    icon: "icon-tint",
    name: "Water",
    selectableItems: [{
        color: "#1e80e3",
        icon: "icon-tint",
        label: "Spring, Pond"
    }, {
        color: "#1e80e3",
        icon: "icon-waterfall",
        label: "Waterfall"
    }, {
        color: "#1e80e3",
        icon: "icon-waterhole",
        label: "Waterhole"
    }, {
        color: "#1e80e3",
        icon: "icon-water-well",
        label: "Water Well"
    }, {
        color: "#1e80e3",
        icon: "icon-cistern",
        label: "Cistern"
    }]
}, {
    color: "#666666",
    icon: "icon-ruins",
    name: "Historic",
    selectableItems: [{
        color: "#666666",
        icon: "icon-ruins",
        label: "Ruins"
    }, {
        color: "#666666",
        icon: "icon-archaeological",
        label: "Archaeological Site"
    }, {
        color: "#666666",
        icon: "icon-memorial",
        label: "Memorial"
    }]
}, {
    color: "#008000",
    icon: "icon-viewpoint",
    name: "Viewpoint",
    selectableItems: [{
        color: "#008000",
        icon: "icon-viewpoint",
        label: "Viewpoint"
    }]
}, {
    color: "#734a08",
    icon: "icon-picnic",
    name: "Camping",
    selectableItems: [{
        color: "#734a08",
        icon: "icon-picnic",
        label: "Picnic Area"
    }, {
        color: "#734a08",
        icon: "icon-campsite",
        label: "Campsite"
    }]
}, {
    color: "#008000",
    icon: "icon-tree",
    name: "Natural",
    selectableItems: [{
        color: "black",
        icon: "icon-cave",
        label: "Cave"
    }, {
        color: "#008000",
        icon: "icon-tree",
        label: "Tree"
    }, {
        color: "#008000",
        icon: "icon-flowers",
        label: "Flowers"
    }]
}, {
    color: "#ffb800",
    icon: "icon-star",
    name: "Other",
    selectableItems: [{
        color: "#ffb800",
        icon: "icon-star",
        label: "Attraction"
    }, {
        color: "#ffb800",
        icon: "icon-artwork",
        label: "Artwork"
    }]
}];

export const DEFAULT_BASE_LAYERS: EditableLayer[] = [{
    key: HIKING_MAP,
    address: Urls.HIKING_STYLE_ADDRESS,
    isEditable: false,
    minZoom: 1,
    maxZoom: 16,
    opacity: 1,
    id: null
}, {
    key: MTB_MAP,
    address: Urls.MTB_STYLE_ADDRESS,
    isEditable: false,
    minZoom: 1,
    maxZoom: 16,
    opacity: 1,
    id: null
}];

/**
 * The base layers that are only available to a subscribed user - the imagery they show comes from a
 * commercial provider and is proxied by our server, which only serves it to a subscribed user.
 */
export const SUBSCRIBED_BASE_LAYERS: EditableLayer[] = [{
    key: SATELLITE_MAP,
    address: Urls.SATELLITE_STYLE_ADDRESS,
    isEditable: false,
    minZoom: 1,
    maxZoom: 19,
    opacity: 1,
    id: null
}];

export const DEFAULT_OVERLAYS: EditableLayer[] = [{
    key: OPEN_HEATMAP,
    address: Urls.HEATMAP_STYLE_ADDRESS,
    isEditable: false,
    minZoom: 1,
    maxZoom: 16,
    opacity: 1,
    id: null
}];

export const initialState =
    {
        configuration: {
            batteryOptimizationType: "screen-on",
            theme: "light",
            isAutomaticRecordingUpload: true,
            isGotLostWarnings: false,
            isShowBatteryConfirmation: true,
            isShowOnboarding: true,
            isFirstActionReported: false,
            isShowKmMarker: false,
            isKeepNorthUp: false,
            isShowSlope: false,
            version: 10,
            language: AVAILABLE_LANGUAGES.find(l => l.code === navigator.language) ?? AVAILABLE_LANGUAGES[0],
            units: "metric",
            dateFormat: "dd/MM/yyyy"
        },
        locationState: {
            longitude: 0,
            latitude: 0,
            zoom: 1
        },
        routes: {
            past: [],
            present: [],
            future: []
        } as StateWithHistory<RouteData[]>,
        routeEditingState: {
            routingType: "Hike",
            selectedRouteId: null,
            opacity: 0.4,
            weight: 9
        },
        recordedRouteState: {
            isAddingPoi: false,
            isRecording: false,
            route: null
        },
        tracesState: {
            traces: []
        },
        layersState: {
            baseLayers: [],
            overlays: [],
            selectedBaseLayerKey: HIKING_MAP,
            expanded: ["Base Layers", "Overlays", POINTS_OF_INTEREST],
            visiblePoisCategories: POINTS_OF_INTEREST_CATEGORIES.map(c => c.name),
            visibleOverlays: [],
            hiddenBaseLayers: [],
            hiddenOverlays: []
        },
        shareUrlsState: {
            shareUrls: [],
            shareUrlsLastModifiedDate: null
        },
        userState: {
            userInfo: null,
            token: null,
            agreedToTheTermsOfService: false,
            prefferedActivityType: "Hiking",
            connectedDeviceProviders: {},
            hiddenDeviceProviders: [],
            recentSearchResults: []
        },
        poiState: {
            selectedPointOfInterest: null,
            uploadMarkerData: null
        },
        inMemoryState: {
            effectiveTheme: "light",
            downloadedAreas: {},
            distance: false,
            following: true,
            isFollowingPaused: false,
            shareUrl: null,
            fileUrl: null,
            baseLayer: null,
            publicRoutesFilter: {
                categories: ["Bicycle", "Hiking", "4x4"],
                difficulty: ["Easy", "Moderate", "Hard", "Very Hard", "Unknown"],
                lengthRange: [0, 50]
            },
            publicRoutesSearchResult: null
        },
        gpsState: {
            tracking: "disabled",
            currentPosition: null
        },
        offlineState: {
            isSubscribed: false,
            uploadPoiQueue: [],
            lastOfflineDetectedDate: null,
            deviceSubscriptionStatus: "not checked",
            serverSubscriptionStatus: "not checked"
        },
        paywallState: {
            lastPaywallShownDate: null,
            appLaunchesSinceLastPaywallShown: 0
        }
    } as MutableApplicationState;
