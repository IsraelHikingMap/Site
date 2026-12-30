import { inject, signal, Service } from "@angular/core";
import { Direction } from "@angular/cdk/bidi";
import { Store } from "@ngxs/store";

import { GetTextCatalogService } from "./gettext-catalog.service";
import { SetLanguageAction } from "../reducers/configuration.reducer";
import { AVAILABLE_LANGUAGES } from "../reducers/initial-state";
import { Urls } from "../urls";
import type { ApplicationState, Language, LanguageCode } from "../models";

@Service()
export class ResourcesService {

    private readonly gettextCatalog = inject(GetTextCatalogService);
    private readonly store = inject(Store);

    /**
     * Bumped whenever the language is (re)loaded, i.e. whenever any translated member
     * below changes. The Proxy in the constructor makes every read of this service
     * register a dependency on this signal, so OnPush components re-render on a language
     * change without needing a full page refresh (replaces the old CheckAlways reliance).
     */
    public readonly languageChanged = signal(0);

    constructor() {
        // Wrap the service so any `resources.*` read (property or method) taken inside a
        // reactive/template context depends on `languageChanged` and refreshes when it bumps.
        return new Proxy(this, {
            get: (target, prop, receiver) => {
                target.languageChanged();
                return Reflect.get(target, prop, receiver);
            }
        });
    }

    public direction: Direction;
    public start: string;
    public end: string;
    public readonly endOfBaseDrapedLayers = "end-of-base-draped-layers";
    public readonly endOfOverlaysDrapedLayers = "end-of-overlays-draped-layers";
    public readonly endOfRoutesDrapedLayers = "end-of-routes-draped-layers";
    public readonly endOfDrapedLayers = "end-of-draped-layers";
    public readonly endOfBaseLayer = "end-of-base-layer";
    public readonly endOfOverlays = "end-of-overlays";
    public readonly endOfClusters = "end-of-clusters";
    public readonly endOfRoutes = "end-of-routes";
    public readonly editRoutePoints = "editing-route-layer-points";
    public readonly editRouteLines = "editing-route-layer-lines";
    public readonly editRouteSource = "editing-route-source";
    public readonly locationIcon = "location-icon-layer";
    public readonly globalPointsLayer = "global-points-layer";
    public readonly globalPointsExternalLayer = "global-points-external-layer";
    public readonly recordedRouteColor = "#FF6600";
    // All the text in the app //
    /////////////////////////////
    public about: string;
    public legend: string;
    public clear: string;
    public editPoint: string;
    public editRoute: string;
    public hikeRouting: string;
    public bikeRouting: string;
    public fourWheelDriveRouting: string;
    public straightLines: string;
    public routeStatistics: string;
    public undo: string;
    public redo: string;
    public search: string;
    public confirm: string;
    public keyboardShortcuts: string;
    public keyboardShortcutsHint: string;
    public closePopupOrExitEditMode: string;
    public deleteSelectedPoint: string;
    public deleteEditedPoint: string;
    public saveAndEditNextPoint: string;
    public saveAndEditPreviousPoint: string;
    public editThisMapUsingOsm: string;
    public openAFile: string;
    public save: string;
    public export: string;
    public deleteLayer: string;
    public mapsAndOverlays: string;
    public manage: string;
    public baseLayerProperties: string;
    public addBaseLayer: string;
    public overlayProperties: string;
    public addOverlay: string;
    public addRoute: string;
    public exportRoute: string;
    public reverseRoute: string;
    public duplicateRoute: string;
    public deleteRoute: string;
    public share: string;
    public saveRouteAndShare: string;
    public saveRouteAndShareWithYourFriends: string;
    public zoomIn: string;
    public zoomOut: string;
    public showMeWhereIAm: string;
    public name: string;
    public address: string;
    public minZoom: string;
    public maxZoom: string;
    public opacity: string;
    public deletePoint: string;
    public showCoordinates: string;
    public length: string;
    public gain: string;
    public loss: string;
    public distanceMarkers: string;
    public distance: string;
    public width: string;
    public searchPlaceHolder: string;
    public searchLandingPlaceHolder: string;
    public recentSearchResults: string;
    public nearby: string;
    public zoomInToSeePlaces: string;
    public selectACategory: string;
    public selectMoreCategoriesOrMoveTheMap: string;
    public noPlacesWithPhotosAround: string;
    public close: string;
    public layerNamePlaceHolder: string;
    public language: string;
    public elevation: string;
    public slope: string;
    public convertToRoute: string;
    public addPointToRoute: string;
    public mtbMap: string;
    public hikingMap: string;
    public satelliteMap: string;
    public hikingTrails: string;
    public openHeatmap: string;
    public route: string;
    public moveToRoute: string;
    public myTraces: string;
    public noTraces: string;
    public mySavedRoutes: string;
    public noSavedRoutes: string;
    public title: string;
    public titlePlaceHolder: string;
    public description: string;
    public descriptionPlaceHolder: string;
    public map: string;
    public startDownload: string;
    public edit: string;
    public update: string;
    public copyLink: string;
    public delete: string;
    public shareWithFacebook: string;
    public shareWithWhatsapp: string;
    public findUnmappedRoutes: string;
    public dirtRoad: string;
    public addThisRouteToOsm: string;
    public uploadTrace: string;
    public selectIcon: string;
    public split: string;
    public merge: string;
    public public: string;
    public private: string;
    public tags: string;
    public categories: string;
    public emptyPoiDescription: string;
    public other: string;
    public natural: string;
    public camping: string;
    public historic: string;
    public uploadPoint: string;
    public website: string;
    public aLinkToAWebsite: string;
    public more: string;
    public termsOfService: string;
    public termsOfServiceElaborated: string;
    public osmTermsOfService: string;
    public wikimediaTermsOfService: string;
    public imgurTermsOfService: string;
    public iHaveReadAndAgree: string;
    public submit: string;
    public updateCurrentSavedRoute: string;
    public yes: string;
    public no: string;
    public ok: string;
    public cancel: string;
    public areYouSure: string;
    public deletionOf: string;
    public logout: string;
    public openInANewWindow: string;
    public openInApp: string;
    public addLink: string;
    public baseMaps: string;
    public overlays: string;
    public privateRoutes: string;
    public runningInBackground: string;
    public camera: string;
    public gallery: string;
    public clearRoute: string;
    public clearPois: string;
    public clearBoth: string;
    public local: string;
    public northUp: string;
    public deleteAllRoutes: string;
    public addToRoutes: string;
    public hourUnit: string;
    public minuteUnit: string;
    public currentSpeed: string;
    public averageSpeed: string;
    public duration: string;
    public reportAnIssue: string;
    public reportAnIssueInstructions: string;
    public reportAnIssueSiteInstructions: string;
    public addPointToActiveRoute: string;
    public settings: string;
    public connectedServices: string;
    public connectedServicesHint: string;
    public hideUnusedServicesHint: string;
    public connected: string;
    public connect: string;
    public disconnect: string;
    public sendToDevice: string;
    public connectServiceFirst: string;
    public routeSentToDevice: string;
    public unableToSendToDevice: string;
    public allowSendingRoutes: string;
    public unableToConnectToService: string;
    public theme: string;
    public themeLight: string;
    public themeDark: string;
    public themeAuto: string;
    public batteryOptimization: string;
    public automaticRecordingUpload: string;
    public automaticRecordingUploadHint: string;
    public offCourseWarnings: string;
    public offCourseWarningsHint: string;
    public navigateWithWaze: string;
    public navigateWithGoogleMaps: string;
    public mapeakPro: string;
    public availableWithMapeakPro: string;
    public mapeakProIsPurchasedInTheApp: string;
    public renewSubscription: string;
    public remainingDistance: string;
    public traveledDistance: string;
    public longPressHint: string;
    public planRouteHere: string;
    public updateLocation: string;
    public attribution: string;
    public measureDistanceFromCurrentLocation: string;
    public thereSoMuchMoreYouCanDoWithOurApp: string;
    public shareLocation: string;
    public facebookWarning: string;
    public moreInfo: string;
    public showSlopes: string;
    public next: string;
    public back: string;
    public maps: string;
    public introMapsDescription: string;
    public routesAndPoints: string;
    public introRoutesAndPointsDescription: string;
    public andSoMuchMore: string;
    public introAndSoMuchMoreDescription: string;
    public centerMe: string;
    public resetData: string;
    public seeAlso: string;
    public weatherForecast: string;
    public rainRadar: string;
    public forecast: string;
    public windAtCloudHeight: string;
    public windNearTheGround: string;
    public play: string;
    public pause: string;
    public radarDataSources: string;
    public screenOn: string;
    public screenOff: string;
    public screenDark: string;
    public deleteAccount: string;
    public manageSubscriptions: string;
    public imageBy: string;
    public notYet: string;
    public imageUploadWaiver: string;
    public noDescriptionAvailableInYourLanguage: string;
    public clickTheMapToSelectAnArea: string;
    public downloadingThisAreaDeletesOldAreas: string;
    public oneAreaNeedsToBeDownloadedAgain: string;
    public areasNeedToBeDownloadedAgain: string;
    public updateNeededForNewFeatures: string;
    public needsToBeDownloadedAgain: string;
    public cantBeUpdatedDownloadAnotherArea: string;
    public download: string;
    public selectAll: string;
    public noDownloadedAreasYet: string;
    public countSelected: string;
    public translated: string;
    public clickToTranslate: string;
    public translating: string;
    public readOutLoud: string;
    public stopReadingOutLoud: string;
    public unableToReadOutLoud: string;
    public minimize: string;
    public restore: string;
    public planAndExplore: string;
    public signIn: string;
    public artwork: string;
    public currentRoute: string;
    public allXRoutes: string;
    public filter: string;
    public sort: string;
    public date: string;
    public difficulty: string;
    public routeType: string;
    public easy: string;
    public moderate: string;
    public hard: string;
    public veryHard: string;
    public unknown: string;
    public contactUsToPublishAPublicRoute: string;
    public activityType: string;
    public editProperties: string;
    public openSavedRoute: string;
    public openInPlanAndExplore: string;
    public FAQ: string;
    public downloadMapForOfflineViewing: string;
    public privacyPolicyTermsOfService: string;
    public privacyNotice: string;
    public privacyNoticeDescription: string;
    public editThisMap: string;
    public list: string;
    public searchSavedRoutesPlaceHolder: string;
    public searchTracesPlaceHolder: string;
    public zoomInToSeeRoutes: string;
    public noRoutesFoundChangeTheFilters: string;
    public noRoutesFoundInThisArea: string;
    public tooManyRoutesFoundZoomInOrChangeTheFilters: string;
    public copyToClipboard: string;
    public findRoutes: string;
    public units: string;
    public metric: string;
    public imperial: string;
    public dateFormat: string;
    public moreFrom: string;
    // Toasts: Errors/Warnings/Success
    public unableToGetSearchResults: string;
    public routeIsHidden: string;
    public pleaseAddPointsToRoute: string;
    public unableToExport: string;
    public unableToLoadFromFile: string;
    public unableToLoadFromUrl: string;
    public unableToGenerateUrl: string;
    public routingFailed: string;
    public routingFailedBuySubscription: string;
    public routingFailedDownloadTheArea: string;
    public unableToLogin: string;
    public unableToSendRoute: string;
    public noUnmappedRoutes: string;
    public unableToFindYourLocation: string;
    public routeAddedSuccessfullyItWillTakeTime: string;
    public fileUploadedSuccessfullyItWillTakeTime: string;
    public unableToUploadFile: string;
    public unableToSaveAnEmptyRoute: string;
    public dataUpdatedSuccessfully: string;
    public dataUpdatedSuccessfullyItWillTakeTimeToSeeIt: string;
    public loginRequired: string;
    public noDescriptionLoginRequired: string;
    public nameInLanguage: string;
    public descriptionInLanguage: string;
    public unableToUploadPoint: string;
    public nameIsAlreadyInUse: string;
    public unableToFindPoi: string;
    public wouldYouLikeToUpdate: string;
    public wouldYouLikeToUpdateThePointWithoutTheTitle: string;
    public lastRecordingDidNotEndWell: string;
    public turnOffBatteryOptimization: string;
    public dontShowThisMessageAgain: string;
    public areYouSureYouWantToDeleteAllRoutes: string;
    public areYouSureYouWantToDeleteTheRoute: string;
    public clickBackAgainToCloseTheApp: string;
    public wrappingThingsUp: string;
    public unableToDeleteSavedRoute: string;
    public preparingDataForIssueReport: string;
    public openingAFilePleaseWait: string;
    public convertingToRoutePleaseWait: string;
    public finishedOpeningTheFile: string;
    public areYouSureYouWantToStopRecording: string;
    public youNeedToLoginToSeeYourTraces: string;
    public downloadFinishedSuccessfully: string;
    public downloadFailedOpenTheAppToTryAgain: string;
    public recommendOfflineDownload: string;
    public allFilesAreUpToDate: string;
    public thisWillDeleteAllCurrentRoutesAreYouSure: string;
    public pleaseFillReport: string;
    public misconfiguredMailApp: string;
    public hiddenRoutesWillNotBeSaved: string;
    public noLocationPermissionOpenAppSettings: string;
    public noLocationPermission: string;
    public tracesAreOnlySavedLocally: string;
    public unexpectedErrorPleaseTryAgainLater: string;
    public trackingIsDisabledWhileEditing: string;
    public jammedPositionReceived: string;
    public newVersionAvailable: string;
    public routeDeleted: string;
    public uploadingDataFromExternalSourceIsNotAllowed: string;
    public pleaseAllowLocationTracking: string;
    public turnOffBatteryOptimizationForDownload: string;
    public webgl2IsNotSupported: string;
    public testWebgl2: string;
    public tooManyRoutes: string;
    public openRoutesPanel: string;
    public thisMightTakeAWhile: string;
    // Legend
    public legendMarkedTrails: string;
    public legendRedMarkedTrail: string;
    public legendBlueMarkedTrail: string;
    public legendGreenMarkedTrail: string;
    public legendBlackMarkedTrail: string;
    public legendUnmarkedTrail: string;
    public legendTracksAndPaths: string;
    public legendPavedRoad: string;
    public legendAllVehicles: string;
    public legend4WDTrack: string;
    public legendDifficult4WDTrack: string;
    public legendChallenging4WDTrack: string;
    public legendPath: string;
    public legendFootPath: string;
    public legendBicyclePath: string;
    public legendSteps: string;
    public legendLaddersAndRungs: string;
    public legendWater: string;
    public legendStream: string;
    public legendWadi: string;
    public legendRiver: string;
    public legendLakeReservoir: string;
    public legendSeasonalLake: string;
    public legendSpringPond: string;
    public legendWaterHole: string;
    public legendWaterWell: string;
    public legendCistern: string;
    public legendWaterfall: string;
    public legendWaterTowerOrTank: string;
    public legendRoads: string;
    public legendMotorway: string;
    public legendTrunk: string;
    public legendPrimary: string;
    public legendSecondary: string;
    public legendTertiary: string;
    public legendUnclassified: string;
    public legendResidential: string;
    public legendBridge: string;
    public legendTunnel: string;
    public legendTransportation: string;
    public legendRailway: string;
    public legendRailwayTunnel: string;
    public legendRailwayStation: string;
    public legendRunwayTaxiway: string;
    public legendAerialway: string;
    public legendPoi: string;
    public legendPicnicArea: string;
    public legendCampsite: string;
    public legendDrinkingWater: string;
    public legendCafe: string;
    public legendRestaurant: string;
    public legendParking: string;
    public legendFuelStation: string;
    public legendConvenienceStore: string;
    public legendLodging: string;
    public legendToilets: string;
    public legendTravelInformation: string;
    public legendGuidepost: string;
    public legendConstructionSite: string;
    public legendViewpoint: string;
    public legendPeak: string;
    public legendRuins: string;
    public legendArchaeologicalSite: string;
    public legendCave: string;
    public legendAttraction: string;
    public legendTree: string;
    public legendFlowers: string;
    public legendSynagogue: string;
    public legendChurch: string;
    public legendMosque: string;
    public legendHolyPlace: string;
    public legendMemorial: string;
    public legendObservationTower: string;
    public legendAntenna: string;
    public legendPowerLine: string;
    public legendPlayground: string;
    public legendBarriers: string;
    public legendOpenEntrance: string;
    public legendNoEntry: string;
    public legendVehicleBlock: string;
    public legendCattleGrid: string;
    public legendFence: string;
    public legendWall: string;
    public legendCliff: string;
    public legendBorders: string;
    public legendBikePark: string;
    public legendNatureReserveNationalPark: string;
    public legendMilitaryArea: string;
    public legendMilitaryTraining: string;
    public legendMinefield: string;
    public legendAreaA: string;
    public legendAreaB: string;
    public legendInternationalBorder: string;
    public legendAmenities: string;
    public legendBikeShop: string;
    public legendFirstAid: string;
    public legendPurpleRegionalTrail: string;
    public legendOrangeRegionalTrail: string;
    public legendCyclingDifficulty: string;
    public legendUnknownScale: string;
    public legendEasyWithDirection: string;
    public legendModerate: string;
    public legendAdvanced: string;
    public legendChallengingWithDirection: string;
    public legendBicycleTrails: string;
    public legendAreas: string;
    public legendCitySettlement: string;
    public legendOrchard: string;
    public legendVineyard: string;
    public legendCrop: string;
    public legendWoods: string;
    public legendGrass: string;
    public legendScrub: string;
    public legendSand: string;
    public legendBeach: string;
    public legendCemetery: string;
    public legendQuarry: string;
    public legendBench: string;
    public legendAlpineHut: string;

    public async initialize() {
        await this.setLanguageInternal(this.store.selectSnapshot((s: ApplicationState) => s.configuration).language);
    }

    private setRtl(rtl: boolean) {
        if (rtl) {
            this.direction = "rtl";
            this.start = "right";
            this.end = "left";
        } else {
            this.direction = "ltr";
            this.start = "left";
            this.end = "right";
        }
    }

    private async setLanguageInternal(language: Language): Promise<void> {
        await this.gettextCatalog.loadRemote(Urls.translations + language.code + ".json?sign=1798633397915");
        this.about = this.gettextCatalog.getString("About");
        this.legend = this.gettextCatalog.getString("Legend");
        this.clear = this.gettextCatalog.getString("Clear");
        this.editPoint = this.gettextCatalog.getString("Edit Point");
        this.editRoute = this.gettextCatalog.getString("Edit Route");
        this.hikeRouting = this.gettextCatalog.getString("Hike Routing");
        this.bikeRouting = this.gettextCatalog.getString("Bike Routing");
        this.fourWheelDriveRouting = this.gettextCatalog.getString("4x4 Routing");
        this.straightLines = this.gettextCatalog.getString("Straight Lines");
        this.routeStatistics = this.gettextCatalog.getString("Route Statistics");
        this.undo = this.gettextCatalog.getString("Undo");
        this.redo = this.gettextCatalog.getString("Redo");
        this.search = this.gettextCatalog.getString("Search");
        this.confirm = this.gettextCatalog.getString("Confirm");
        this.keyboardShortcuts = this.gettextCatalog.getString("Keyboard Shortcuts");
        this.keyboardShortcutsHint = this.gettextCatalog.getString("Most shortcuts are ignored while typing in a text field.");
        this.closePopupOrExitEditMode = this.gettextCatalog.getString("Close a popup, close the sidebar or exit edit mode");
        this.deleteSelectedPoint = this.gettextCatalog.getString("Delete the point the popup belongs to");
        this.deleteEditedPoint = this.gettextCatalog.getString("Delete the point being edited and edit the next one");
        this.saveAndEditNextPoint = this.gettextCatalog.getString("Save and edit the next point");
        this.saveAndEditPreviousPoint = this.gettextCatalog.getString("Save and edit the previous point");
        this.editThisMapUsingOsm = this.gettextCatalog.getString("Edit This Map Using OSM");
        this.openAFile = this.gettextCatalog.getString("Open a File");
        this.save = this.gettextCatalog.getString("Save");
        this.export = this.gettextCatalog.getString("Export");
        this.deleteLayer = this.gettextCatalog.getString("Delete Layer");
        this.mapsAndOverlays = this.gettextCatalog.getString("Maps and Overlays");
        this.manage = this.gettextCatalog.getString("Manage");
        this.baseLayerProperties = this.gettextCatalog.getString("Base Layer Properties");
        this.addBaseLayer = this.gettextCatalog.getString("Add Base Layer");
        this.overlayProperties = this.gettextCatalog.getString("Overlay Properties");
        this.addOverlay = this.gettextCatalog.getString("Add Overlay");
        this.addRoute = this.gettextCatalog.getString("Add Route");
        this.exportRoute = this.gettextCatalog.getString("Export Route");
        this.reverseRoute = this.gettextCatalog.getString("Reverse Route");
        this.duplicateRoute = this.gettextCatalog.getString("Duplicate Route");
        this.deleteRoute = this.gettextCatalog.getString("Delete Route");
        this.share = this.gettextCatalog.getString("Share");
        this.saveRouteAndShare = this.gettextCatalog.getString("Save Route and Share");
        this.saveRouteAndShareWithYourFriends = this.gettextCatalog.getString("Save Route and Share With Your Friends!");
        this.zoomIn = this.gettextCatalog.getString("Zoom In");
        this.zoomOut = this.gettextCatalog.getString("Zoom Out");
        this.showMeWhereIAm = this.gettextCatalog.getString("Show Me Where I am");
        this.name = this.gettextCatalog.getString("Name");
        this.address = this.gettextCatalog.getString("Address");
        this.minZoom = this.gettextCatalog.getString("Min Zoom");
        this.maxZoom = this.gettextCatalog.getString("Max Zoom");
        this.opacity = this.gettextCatalog.getString("Opacity");
        this.deletePoint = this.gettextCatalog.getString("Delete Point");
        this.showCoordinates = this.gettextCatalog.getString("Show Coordinates");
        // end
        this.length = this.gettextCatalog.getString("Length");
        this.gain = this.gettextCatalog.getString("Gain");
        this.loss = this.gettextCatalog.getString("Loss");
        this.distanceMarkers = this.gettextCatalog.getString("Distance markers");
        this.distance = this.gettextCatalog.getString("Distance");
        this.width = this.gettextCatalog.getString("Width");
        this.searchPlaceHolder = this.gettextCatalog.getString("Type to search...");
        this.searchLandingPlaceHolder = this.gettextCatalog.getString("Where do you want to go?");
        this.recentSearchResults = this.gettextCatalog.getString("Recent");
        this.nearby = this.gettextCatalog.getString("Nearby");
        this.zoomInToSeePlaces = this.gettextCatalog.getString("Zoom in to see places...");
        this.selectACategory = this.gettextCatalog.getString("Select a category above...");
        this.selectMoreCategoriesOrMoveTheMap = this.gettextCatalog.getString("Select more categories or move the map to see places...");
        this.noPlacesWithPhotosAround = this.gettextCatalog.getString("No places with photos around, move the map...");
        this.close = this.gettextCatalog.getString("Close");
        this.layerNamePlaceHolder = this.gettextCatalog.getString("The name to be displayed in the maps or overlays list");
        this.language = this.gettextCatalog.getString("Language");
        this.elevation = this.gettextCatalog.getString("Elevation");
        this.slope = this.gettextCatalog.getString("Slope");
        this.convertToRoute = this.gettextCatalog.getString("Convert to Route");
        this.addPointToRoute = this.gettextCatalog.getString("Add Point to Route");
        this.mtbMap = this.gettextCatalog.getString("MTB Map");
        this.hikingMap = this.gettextCatalog.getString("Hiking Map");
        this.satelliteMap = this.gettextCatalog.getString("Satellite Map");
        this.hikingTrails = this.gettextCatalog.getString("Hiking Trails");
        this.openHeatmap = this.gettextCatalog.getString("Open Heatmap");
        this.route = this.gettextCatalog.getString("Route");
        this.moveToRoute = this.gettextCatalog.getString("Move to Route");
        this.myTraces = this.gettextCatalog.getString("My Traces");
        this.noTraces = this.gettextCatalog.getString("No traces yet - uploading some to OSM helps improve the map for everyone.");
        this.mySavedRoutes = this.gettextCatalog.getString("My Saved Routes");
        this.noSavedRoutes = this.gettextCatalog.getString("No saved routes were found...");
        this.title = this.gettextCatalog.getString("Title");
        this.titlePlaceHolder = this.gettextCatalog.getString("The title for your saved route.");
        this.description = this.gettextCatalog.getString("Description");
        this.descriptionPlaceHolder = this.gettextCatalog.getString("A few words about the route you are saving.");
        this.map = this.gettextCatalog.getString("Map");
        this.startDownload = this.gettextCatalog.getString("Start Download");
        // end
        this.edit = this.gettextCatalog.getString("Edit");
        this.update = this.gettextCatalog.getString("Update");
        this.copyLink = this.gettextCatalog.getString("Copy Link");
        this.delete = this.gettextCatalog.getString("Delete");
        this.shareWithFacebook = this.gettextCatalog.getString("Share With Facebook");
        this.shareWithWhatsapp = this.gettextCatalog.getString("Share With WhatsApp");
        this.findUnmappedRoutes = this.gettextCatalog.getString("Find Unmapped Routes");
        this.dirtRoad = this.gettextCatalog.getString("Dirt Road");
        this.addThisRouteToOsm = this.gettextCatalog.getString("Add This Route to OSM");
        this.uploadTrace = this.gettextCatalog.getString("Upload a trace");
        this.selectIcon = this.gettextCatalog.getString("Select Icon");
        this.split = this.gettextCatalog.getString("Split");
        this.merge = this.gettextCatalog.getString("Merge");
        this.public = this.gettextCatalog.getString("Public");
        this.private = this.gettextCatalog.getString("Private");
        this.tags = this.gettextCatalog.getString("Tags");
        this.categories = this.gettextCatalog.getString("Categories");
        this.emptyPoiDescription = this.gettextCatalog.getString("Add a description here by clicking the edit button.");
        this.other = this.gettextCatalog.getString("Other");
        this.natural = this.gettextCatalog.getString("Natural");
        this.camping = this.gettextCatalog.getString("Camping");
        this.historic = this.gettextCatalog.getString("Historic");
        this.uploadPoint = this.gettextCatalog.getString("Upload point to OpenStreetMap");
        this.website = this.gettextCatalog.getString("Website");
        this.aLinkToAWebsite = this.gettextCatalog.getString("A link to a website");
        this.more = this.gettextCatalog.getString("More...");
        this.termsOfService = this.gettextCatalog.getString("Terms of Service");
        this.termsOfServiceElaborated = this.gettextCatalog.getString("Elaborated terms of service of this site, OSM and wikimedia");
        this.osmTermsOfService = this.gettextCatalog.getString("OSM terms of service");
        this.wikimediaTermsOfService = this.gettextCatalog.getString("Wikimedia terms of service");
        this.imgurTermsOfService = this.gettextCatalog.getString("Imgur terms of service");
        this.iHaveReadAndAgree = this.gettextCatalog.getString("I have read and agree to the terms");
        this.submit = this.gettextCatalog.getString("Submit");
        this.updateCurrentSavedRoute = this.gettextCatalog.getString("Update the current saved route");
        this.yes = this.gettextCatalog.getString("Yes");
        this.no = this.gettextCatalog.getString("No");
        this.ok = this.gettextCatalog.getString("OK");
        this.cancel = this.gettextCatalog.getString("Cancel");
        this.areYouSure = this.gettextCatalog.getString("Are you sure?");
        this.deletionOf = this.gettextCatalog.getString("Deletion of");
        this.logout = this.gettextCatalog.getString("Logout");
        this.openInANewWindow = this.gettextCatalog.getString("Open in a new window");
        this.openInApp = this.gettextCatalog.getString("Open in App");
        this.addLink = this.gettextCatalog.getString("Add link");
        this.baseMaps = this.gettextCatalog.getString("Base Maps");
        this.overlays = this.gettextCatalog.getString("Overlays");
        this.privateRoutes = this.gettextCatalog.getString("Private Routes");
        this.runningInBackground = this.gettextCatalog.getString("Running in the background");
        this.camera = this.gettextCatalog.getString("Camera");
        this.gallery = this.gettextCatalog.getString("Gallery");
        this.clearRoute = this.gettextCatalog.getString("Clear Route");
        this.clearPois = this.gettextCatalog.getString("Clear Points");
        this.clearBoth = this.gettextCatalog.getString("Clear Both");
        this.local = this.gettextCatalog.getString("Local");
        this.northUp = this.gettextCatalog.getString("North-Up");
        this.deleteAllRoutes = this.gettextCatalog.getString("Delete All Routes");
        this.addToRoutes = this.gettextCatalog.getString("Add to routes");
        this.hourUnit = this.gettextCatalog.getString("hr");
        this.minuteUnit = this.gettextCatalog.getString("min");
        this.currentSpeed = this.gettextCatalog.getString("Current speed");
        this.averageSpeed = this.gettextCatalog.getString("Average speed");
        this.duration = this.gettextCatalog.getString("Duration");
        this.reportAnIssue = this.gettextCatalog.getString("Report an issue");
        this.reportAnIssueInstructions = this.gettextCatalog.getString("Report an issue instructions");
        this.reportAnIssueSiteInstructions = this.gettextCatalog.getString("Report an issue site instructions");
        this.addPointToActiveRoute = this.gettextCatalog.getString("Add point to active route");
        this.settings = this.gettextCatalog.getString("Settings");
        this.connectedServices = this.gettextCatalog.getString("Connected services");
        this.connectedServicesHint = this.gettextCatalog.getString("Send the routes you plan to your watch or bike computer");
        this.hideUnusedServicesHint = this.gettextCatalog.getString("Turn off the services you do not use to hide them when sending a route");
        this.connected = this.gettextCatalog.getString("Connected");
        this.connect = this.gettextCatalog.getString("Connect");
        this.disconnect = this.gettextCatalog.getString("Disconnect");
        this.sendToDevice = this.gettextCatalog.getString("Send to device");
        this.connectServiceFirst = this.gettextCatalog.getString("Connect the service in the settings first");
        this.routeSentToDevice = this.gettextCatalog.getString("The route was sent to your device");
        this.unableToSendToDevice = this.gettextCatalog.getString("Unable to send the route to your device");
        this.allowSendingRoutes = this.gettextCatalog.getString("Sending routes is not allowed, disconnect and connect again in the settings and keep all permissions on");
        this.unableToConnectToService = this.gettextCatalog.getString("Unable to connect to the service");
        this.theme = this.gettextCatalog.getString("Theme");
        this.themeLight = this.gettextCatalog.getString("Light");
        this.themeDark = this.gettextCatalog.getString("Dark");
        this.themeAuto = this.gettextCatalog.getString("Automatic");
        this.batteryOptimization = this.gettextCatalog.getString("Battery optimization");
        this.automaticRecordingUpload = this.gettextCatalog.getString("Automatic upload of recording");
        this.automaticRecordingUploadHint = this.gettextCatalog.getString("Allows you to automatically upload a recorded " +
            "route when you finish recording");
        this.offCourseWarnings = this.gettextCatalog.getString("Off course warnings");
        this.offCourseWarningsHint = this.gettextCatalog.getString("Lets you know when your planned route " +
            "is more than 50 meters from your current position");
        this.navigateWithWaze = this.gettextCatalog.getString("Navigate with Waze");
        this.navigateWithGoogleMaps = this.gettextCatalog.getString("Navigate with Google Maps");
        this.mapeakPro = this.gettextCatalog.getString("Mapeak Pro");
        this.availableWithMapeakPro = this.gettextCatalog.getString("Available with Mapeak Pro");
        this.mapeakProIsPurchasedInTheApp = this.gettextCatalog.getString("Mapeak Pro can be purchased in the Mapeak app for Android and iOS");
        this.renewSubscription = this.gettextCatalog.getString("Renew subscription");
        this.remainingDistance = this.gettextCatalog.getString("Remaining distance");
        this.traveledDistance = this.gettextCatalog.getString("Traveled distance");
        this.longPressHint = this.gettextCatalog.getString("Long press on any button will show its usage");
        this.planRouteHere = this.gettextCatalog.getString("Plan Route Here");
        this.updateLocation = this.gettextCatalog.getString("Update the point's location");
        this.attribution = this.gettextCatalog.getString("Attribution");
        this.measureDistanceFromCurrentLocation = this.gettextCatalog.getString("Measure distance from current location");
        this.shareLocation = this.gettextCatalog.getString("Share Location");
        this.facebookWarning = this.gettextCatalog.getString("Explanation on how to open Facebook link outside facebook");
        this.moreInfo = this.gettextCatalog.getString("More Info...");
        this.showSlopes = this.gettextCatalog.getString("Show Slopes");
        this.next = this.gettextCatalog.getString("Next");
        this.back = this.gettextCatalog.getString("Back");
        this.maps = this.gettextCatalog.getString("Maps");
        this.introMapsDescription = this.gettextCatalog.getString("Intro dialog description for maps");
        this.routesAndPoints = this.gettextCatalog.getString("Routes and Points");
        this.introRoutesAndPointsDescription = this.gettextCatalog.getString("Intro dialog description for routes and points");
        this.andSoMuchMore = this.gettextCatalog.getString("And So Much More!");
        this.introAndSoMuchMoreDescription = this.gettextCatalog.getString("Intro dialog description for 'so much more'");
        this.centerMe = this.gettextCatalog.getString("Center Me");
        this.resetData = this.gettextCatalog.getString("Reset Data");
        this.seeAlso = this.gettextCatalog.getString("See Also");
        this.weatherForecast = this.gettextCatalog.getString("Weather Forecast");
        this.rainRadar = this.gettextCatalog.getString("Rain Radar");
        this.forecast = this.gettextCatalog.getString("Forecast");
        this.windAtCloudHeight = this.gettextCatalog.getString("Wind at cloud height");
        this.windNearTheGround = this.gettextCatalog.getString("Wind near the ground");
        this.play = this.gettextCatalog.getString("Play");
        this.pause = this.gettextCatalog.getString("Pause");
        this.radarDataSources = this.gettextCatalog.getString("Radar data sources");
        this.screenOn = this.gettextCatalog.getString("Keep screen on");
        this.screenOff = this.gettextCatalog.getString("Allow turning off the screen");
        this.screenDark = this.gettextCatalog.getString("Darken the screen");
        this.deleteAccount = this.gettextCatalog.getString("Delete Account");
        this.manageSubscriptions = this.gettextCatalog.getString("Manage subscriptions");
        this.imageBy = this.gettextCatalog.getString("Image by");
        this.notYet = this.gettextCatalog.getString("Not yet...");
        this.imageUploadWaiver = this.gettextCatalog.getString("The pictures I will upload are my own work, and they can be used without any restrictions.");
        this.noDescriptionAvailableInYourLanguage = this.gettextCatalog.getString("No description available in your language");
        this.clickTheMapToSelectAnArea = this.gettextCatalog.getString("Click the map to select an area");
        this.downloadingThisAreaDeletesOldAreas = this.gettextCatalog.getString("Downloading this area will delete the old areas it overlaps: {{names}}. Continue?");
        this.oneAreaNeedsToBeDownloadedAgain = this.gettextCatalog.getString("One area needs to be downloaded again");
        this.areasNeedToBeDownloadedAgain = this.gettextCatalog.getString("{{count}} areas need to be downloaded again");
        this.updateNeededForNewFeatures = this.gettextCatalog.getString("Update needed for new features");
        this.needsToBeDownloadedAgain = this.gettextCatalog.getString("Needs to be downloaded again");
        this.cantBeUpdatedDownloadAnotherArea = this.gettextCatalog.getString("Can't be updated, delete it and download an area instead");
        this.download = this.gettextCatalog.getString("Download");
        this.selectAll = this.gettextCatalog.getString("Select all");
        this.noDownloadedAreasYet = this.gettextCatalog.getString("No downloaded areas yet");
        this.countSelected = this.gettextCatalog.getString("{{count}} selected");
        this.translated = this.gettextCatalog.getString("Translated, click to view original text");
        this.clickToTranslate = this.gettextCatalog.getString("Click to translate");
        this.translating = this.gettextCatalog.getString("Translating...");
        this.readOutLoud = this.gettextCatalog.getString("Read out loud");
        this.stopReadingOutLoud = this.gettextCatalog.getString("Stop reading out loud");
        this.unableToReadOutLoud = this.gettextCatalog.getString("Unable to read this text out loud");
        this.minimize = this.gettextCatalog.getString("Minimize");
        this.restore = this.gettextCatalog.getString("Restore");
        this.planAndExplore = this.gettextCatalog.getString("Plan & Explore");
        this.signIn = this.gettextCatalog.getString("Sign in!");
        this.artwork = this.gettextCatalog.getString("Artwork");
        this.currentRoute = this.gettextCatalog.getString("Current Route");
        this.allXRoutes = this.gettextCatalog.getString("All {{count}} Routes");
        this.filter = this.gettextCatalog.getString("Filter");
        this.sort = this.gettextCatalog.getString("Sort");
        this.date = this.gettextCatalog.getString("Date");
        this.difficulty = this.gettextCatalog.getString("Difficulty");
        this.routeType = this.gettextCatalog.getString("Route Type");
        this.easy = this.gettextCatalog.getString("Easy");
        this.moderate = this.gettextCatalog.getString("Moderate");
        this.hard = this.gettextCatalog.getString("Hard");
        this.veryHard = this.gettextCatalog.getString("Very Hard");
        this.unknown = this.gettextCatalog.getString("Unknown");
        this.contactUsToPublishAPublicRoute = this.gettextCatalog.getString("Contact us to publish a public route");
        this.activityType = this.gettextCatalog.getString("Activity Type");
        this.editProperties = this.gettextCatalog.getString("Edit Properties");
        this.openSavedRoute = this.gettextCatalog.getString("Open Saved Route");
        this.openInPlanAndExplore = this.gettextCatalog.getString("Open in Plan & Explore");
        this.FAQ = this.gettextCatalog.getString("F.A.Q");
        this.downloadMapForOfflineViewing = this.gettextCatalog.getString("Download Map for Offline viewing");
        this.privacyPolicyTermsOfService = this.gettextCatalog.getString("Privacy Policy and Terms of Service");
        this.privacyNotice = this.gettextCatalog.getString("Privacy Notice");
        this.privacyNoticeDescription = this.gettextCatalog.getString("We collect some data to run and improve Mapeak. " +
            "Our privacy policy explains what is collected, how it is used and the choices you have.");
        this.editThisMap = this.gettextCatalog.getString("Edit this map");
        this.list = this.gettextCatalog.getString("List");
        this.searchSavedRoutesPlaceHolder = this.gettextCatalog.getString("Search saved routes...");
        this.searchTracesPlaceHolder = this.gettextCatalog.getString("Search traces...");
        this.zoomInToSeeRoutes = this.gettextCatalog.getString("Zoom in the map to see routes...");
        this.noRoutesFoundChangeTheFilters = this.gettextCatalog.getString("No routes found, change the filters...");
        this.noRoutesFoundInThisArea = this.gettextCatalog.getString("No routes found in this area...");
        this.tooManyRoutesFoundZoomInOrChangeTheFilters = this.gettextCatalog.getString("Too many routes found, zoom in the map or change the filters...");
        this.copyToClipboard = this.gettextCatalog.getString("Copy to clipboard");
        this.findRoutes = this.gettextCatalog.getString("Find Routes");
        this.units = this.gettextCatalog.getString("Units");
        this.metric = this.gettextCatalog.getString("Metric");
        this.imperial = this.gettextCatalog.getString("Imperial");
        this.dateFormat = this.gettextCatalog.getString("Date Format");
        this.moreFrom = this.gettextCatalog.getString("More from");
        // Toasts: Errors/Warnings/Success
        this.unableToGetSearchResults = this.gettextCatalog.getString("Unable to get search results...");
        this.routeIsHidden = this.gettextCatalog.getString("Route is hidden...");
        this.pleaseAddPointsToRoute = this.gettextCatalog.getString("Please add points to route...");
        this.unableToExport = this.gettextCatalog.getString("Unable to export...");
        this.unableToLoadFromFile = this.gettextCatalog.getString("Unable to extract geographic information from the file...");
        this.unableToLoadFromUrl = this.gettextCatalog.getString("Unable to load from URL...");
        this.unableToGenerateUrl = this.gettextCatalog.getString("Unable to generate URL, please try again later...");
        this.routingFailed = this.gettextCatalog.getString("Routing failed...");
        this.routingFailedBuySubscription = this.gettextCatalog.getString("Routing failed, consider buying a subscription for offline maps.");
        this.routingFailedDownloadTheArea = this.gettextCatalog.getString("Routing failed, please download this area for offline routing.");
        this.unableToLogin = this.gettextCatalog.getString("Unable to login...");
        this.unableToSendRoute = this.gettextCatalog.getString("Unable to send route...");
        this.noUnmappedRoutes = this.gettextCatalog.getString("No unmapped routes! :-)");
        this.unableToFindYourLocation = this.gettextCatalog.getString("Unable to find your location...");
        this.routeAddedSuccessfullyItWillTakeTime = this.gettextCatalog
            .getString("Route added successfully, It will take some time for the map to update.");
        this.fileUploadedSuccessfullyItWillTakeTime = this.gettextCatalog
            .getString("File uploaded successfully, It will take some time to add it to OSM database.");
        this.unableToUploadFile = this.gettextCatalog.getString("Unable to upload the file...");
        this.unableToSaveAnEmptyRoute = this.gettextCatalog
            .getString("Unable to save an empty route, Please add more points to the route and try again.");
        this.dataUpdatedSuccessfully = this.gettextCatalog.getString("The data was updated successfully!");
        this.dataUpdatedSuccessfullyItWillTakeTimeToSeeIt = this.gettextCatalog
            .getString("The data was updated successfully! It will take time to see it on the map...");
        this.loginRequired = this.gettextCatalog
            .getString("In order to do that you'd need to login first");
        this.noDescriptionLoginRequired = this.gettextCatalog
            .getString("There's no description :-(. To add one you'll need to login to OSM first, " +
                "please use the button in the upper right corner to login.");
        this.nameInLanguage = this.gettextCatalog.getString("Name in {{translation language}}");
        this.descriptionInLanguage = this.gettextCatalog.getString("Description in {{translation language}}");
        this.unableToUploadPoint = this.gettextCatalog
            .getString("Unable to upload the point to OpenStreetMap, please try again later...");
        this.nameIsAlreadyInUse = this.gettextCatalog.getString("This name is already in use");
        this.unableToFindPoi = this.gettextCatalog.getString("Unable to find the required point of interest...");
        this.wouldYouLikeToUpdate = this.gettextCatalog.getString("Would you like to update:");
        this.wouldYouLikeToUpdateThePointWithoutTheTitle = this.gettextCatalog
            .getString("Would you like to update the point without the title?");
        this.lastRecordingDidNotEndWell = this.gettextCatalog.getString("Last recording did not end well. Feel free to start a new one.");
        this.turnOffBatteryOptimization = this.gettextCatalog
            .getString("For reliable tracking, turn off battery optimization for this app in your device settings.");
        this.dontShowThisMessageAgain = this.gettextCatalog.getString("Don't show this message again");
        this.areYouSureYouWantToDeleteAllRoutes = this.gettextCatalog.getString("Are you sure you want to delete all {{count}} routes?");
        this.areYouSureYouWantToDeleteTheRoute = this.gettextCatalog.getString("Are you sure you want to delete the route?");
        this.clickBackAgainToCloseTheApp = this.gettextCatalog.getString("Click back again to close the app");
        this.wrappingThingsUp = this.gettextCatalog.getString("Wrapping things up, please wait a few seconds...");
        this.unableToDeleteSavedRoute = this.gettextCatalog.getString("Unable to delete the saved route...");
        this.preparingDataForIssueReport = this.gettextCatalog.getString("Preparing data for issue report...");
        this.openingAFilePleaseWait = this.gettextCatalog.getString("Opening file, this might take a while, please don't close the app...");
        this.convertingToRoutePleaseWait = this.gettextCatalog.getString("Converting to a route, this might take a while...");
        this.finishedOpeningTheFile = this.gettextCatalog.getString("Finished opening file! :-)");
        this.areYouSureYouWantToStopRecording = this.gettextCatalog.getString("Are you sure you want to stop the current recording?");
        this.youNeedToLoginToSeeYourTraces = this.gettextCatalog.getString("Log in to see your traces - tap the frowning face icon at the top.");
        this.downloadFinishedSuccessfully = this.gettextCatalog.getString("Download finished successfully!");
        this.downloadFailedOpenTheAppToTryAgain = this.gettextCatalog.getString("Download failed, open the app to try again");
        this.recommendOfflineDownload = this.gettextCatalog
            .getString("We recommend you to download offline files, would you like to do that now?");
        this.allFilesAreUpToDate = this.gettextCatalog.getString("All files are up-to-date :-)");
        this.thereSoMuchMoreYouCanDoWithOurApp = this.gettextCatalog.getString("There's so much more you can do with our app");
        this.thisWillDeleteAllCurrentRoutesAreYouSure = this.gettextCatalog
            .getString("This will delete all current routes. Are you sure?");
        this.pleaseFillReport = this.gettextCatalog
            .getString("Please fill in the details of the issue in the e-mail message that will be shown soon and send it");
        this.misconfiguredMailApp = this.gettextCatalog
            .getString("No e-mail app was found on this device. Please install or set up an e-mail app and try again");
        this.hiddenRoutesWillNotBeSaved = this.gettextCatalog.getString("Hidden routes will not be saved...");
        this.noLocationPermissionOpenAppSettings = this.gettextCatalog.getString("There's no permission to use your location. " +
            "Would you like to open the app settings?");
        this.noLocationPermission = this.gettextCatalog.getString("There's no permission to use your location.");
        this.tracesAreOnlySavedLocally = this.gettextCatalog.getString("Traces are only saved locally. " +
            "You can change that in the settings screen.");
        this.unexpectedErrorPleaseTryAgainLater = this.gettextCatalog.getString("Oops, something went wrong. Please try again later");
        this.trackingIsDisabledWhileEditing = this.gettextCatalog.getString("GPS tracking is disabled while editing.");
        this.jammedPositionReceived = this.gettextCatalog.getString("Jammed position received...");
        this.newVersionAvailable = this.gettextCatalog.getString("A new app version is available. Do you want to update?");
        this.routeDeleted = this.gettextCatalog.getString("Route deleted");
        this.uploadingDataFromExternalSourceIsNotAllowed = this.gettextCatalog.getString("Uploading data from external source is not allowed...");
        this.pleaseAllowLocationTracking = this.gettextCatalog.getString("Please allow location tracking");
        this.turnOffBatteryOptimizationForDownload = this.gettextCatalog
            .getString("To keep downloading while the app is in the background, turn off battery optimization for this app in your device settings.");
        this.webgl2IsNotSupported = this.gettextCatalog
            .getString("The map can not be shown since WebGL2 is not available. Please update your browser and make sure hardware acceleration is turned on in its settings.");
        this.testWebgl2 = this.gettextCatalog.getString("Test WebGL2");
        this.tooManyRoutes = this.gettextCatalog.getString("You have more than 10 routes which can cause performance issues.");
        this.openRoutesPanel = this.gettextCatalog.getString("Open routes panel");
        this.thisMightTakeAWhile = this.gettextCatalog.getString("This might take a while");
        // Legend
        this.legendMarkedTrails = this.gettextCatalog.getString("Marked Trails");
        this.legendRedMarkedTrail = this.gettextCatalog.getString("Red Marked Trail");
        this.legendBlueMarkedTrail = this.gettextCatalog.getString("Blue Marked Trail");
        this.legendGreenMarkedTrail = this.gettextCatalog.getString("Green Marked Trail");
        this.legendBlackMarkedTrail = this.gettextCatalog.getString("Black Marked Trail");
        this.legendUnmarkedTrail = this.gettextCatalog.getString("Unmarked Trail");
        this.legendTracksAndPaths = this.gettextCatalog.getString("Tracks and Paths");
        this.legendPavedRoad = this.gettextCatalog.getString("Paved Road");
        this.legendAllVehicles = this.gettextCatalog.getString("All Vehicles");
        this.legend4WDTrack = this.gettextCatalog.getString("4WD Track");
        this.legendDifficult4WDTrack = this.gettextCatalog.getString("Difficult 4WD Track");
        this.legendChallenging4WDTrack = this.gettextCatalog.getString("Challenging 4WD Track");
        this.legendPath = this.gettextCatalog.getString("Path");
        this.legendFootPath = this.gettextCatalog.getString("Foot Path");
        this.legendBicyclePath = this.gettextCatalog.getString("Bicycle Path");
        this.legendSteps = this.gettextCatalog.getString("Steps");
        this.legendLaddersAndRungs = this.gettextCatalog.getString("Ladders and Rungs");
        this.legendWater = this.gettextCatalog.getString("Water");
        this.legendStream = this.gettextCatalog.getString("Stream");
        this.legendWadi = this.gettextCatalog.getString("Wadi");
        this.legendRiver = this.gettextCatalog.getString("River");
        this.legendLakeReservoir = this.gettextCatalog.getString("Lake, Reservoir");
        this.legendSeasonalLake = this.gettextCatalog.getString("Seasonal Lake or Reservoir, Dry Riverbed, Wetland");
        this.legendSpringPond = this.gettextCatalog.getString("Spring, Pond");
        this.legendWaterHole = this.gettextCatalog.getString("Waterhole");
        this.legendWaterWell = this.gettextCatalog.getString("Water Well");
        this.legendCistern = this.gettextCatalog.getString("Cistern");
        this.legendWaterfall = this.gettextCatalog.getString("Waterfall");
        this.legendWaterTowerOrTank = this.gettextCatalog.getString("Water Tower or Water Tank");
        this.legendRoads = this.gettextCatalog.getString("Roads");
        this.legendMotorway = this.gettextCatalog.getString("Motorway");
        this.legendTrunk = this.gettextCatalog.getString("Trunk");
        this.legendPrimary = this.gettextCatalog.getString("Primary");
        this.legendSecondary = this.gettextCatalog.getString("Secondary");
        this.legendTertiary = this.gettextCatalog.getString("Tertiary");
        this.legendUnclassified = this.gettextCatalog.getString("Unclassified");
        this.legendResidential = this.gettextCatalog.getString("Residential");
        this.legendBridge = this.gettextCatalog.getString("Bridge");
        this.legendTunnel = this.gettextCatalog.getString("Tunnel");
        this.legendTransportation = this.gettextCatalog.getString("Transportation");
        this.legendRailway = this.gettextCatalog.getString("Railway");
        this.legendRailwayTunnel = this.gettextCatalog.getString("Railway Tunnel");
        this.legendRailwayStation = this.gettextCatalog.getString("Railway Station");
        this.legendRunwayTaxiway = this.gettextCatalog.getString("Airfield with Runway and Taxiway");
        this.legendAerialway = this.gettextCatalog.getString("Aerialway");
        this.legendPoi = this.gettextCatalog.getString("Points of Interest");
        this.legendPicnicArea = this.gettextCatalog.getString("Picnic Area");
        this.legendCampsite = this.gettextCatalog.getString("Campsite");
        this.legendDrinkingWater = this.gettextCatalog.getString("Drinking Water");
        this.legendCafe = this.gettextCatalog.getString("Café");
        this.legendRestaurant = this.gettextCatalog.getString("Restaurant");
        this.legendParking = this.gettextCatalog.getString("Parking");
        this.legendFuelStation = this.gettextCatalog.getString("Fuel Station");
        this.legendConvenienceStore = this.gettextCatalog.getString("Convenience Store");
        this.legendLodging = this.gettextCatalog.getString("Lodging");
        this.legendToilets = this.gettextCatalog.getString("Toilets");
        this.legendTravelInformation = this.gettextCatalog.getString("Travel Information");
        this.legendGuidepost = this.gettextCatalog.getString("Guidepost");
        this.legendViewpoint = this.gettextCatalog.getString("Viewpoint");
        this.legendPeak = this.gettextCatalog.getString("Peak");
        this.legendRuins = this.gettextCatalog.getString("Ruins");
        this.legendArchaeologicalSite = this.gettextCatalog.getString("Archaeological Site");
        this.legendCave = this.gettextCatalog.getString("Cave");
        this.legendAttraction = this.gettextCatalog.getString("Attraction");
        this.legendTree = this.gettextCatalog.getString("Tree");
        this.legendFlowers = this.gettextCatalog.getString("Flowers");
        this.legendSynagogue = this.gettextCatalog.getString("Synagogue");
        this.legendChurch = this.gettextCatalog.getString("Church");
        this.legendMosque = this.gettextCatalog.getString("Mosque");
        this.legendHolyPlace = this.gettextCatalog.getString("Holy Place");
        this.legendMemorial = this.gettextCatalog.getString("Memorial");
        this.legendObservationTower = this.gettextCatalog.getString("Observation Tower");
        this.legendAntenna = this.gettextCatalog.getString("Antenna");
        this.legendPowerLine = this.gettextCatalog.getString("Power Line");
        this.legendPlayground = this.gettextCatalog.getString("Playground");
        this.legendBarriers = this.gettextCatalog.getString("Barriers");
        this.legendOpenEntrance = this.gettextCatalog.getString("Open Entrance");
        this.legendNoEntry = this.gettextCatalog.getString("No Entry");
        this.legendVehicleBlock = this.gettextCatalog.getString("Vehicle Block");
        this.legendCattleGrid = this.gettextCatalog.getString("Cattle Grid");
        this.legendFence = this.gettextCatalog.getString("Fence");
        this.legendWall = this.gettextCatalog.getString("Wall");
        this.legendCliff = this.gettextCatalog.getString("Cliff");
        this.legendBorders = this.gettextCatalog.getString("Borders and Special Areas");
        this.legendBikePark = this.gettextCatalog.getString("Bike Park");
        this.legendNatureReserveNationalPark = this.gettextCatalog.getString("Nature Reserve, National Park");
        this.legendMilitaryArea = this.gettextCatalog.getString("Military Area");
        this.legendMilitaryTraining = this.gettextCatalog.getString("Military Training");
        this.legendMinefield = this.gettextCatalog.getString("Minefield");
        this.legendAreaA = this.gettextCatalog.getString("Area A");
        this.legendAreaB = this.gettextCatalog.getString("Area B");
        this.legendInternationalBorder = this.gettextCatalog.getString("International Border");
        this.legendAmenities = this.gettextCatalog.getString("Amenities");
        this.legendBikeShop = this.gettextCatalog.getString("Bike Shop");
        this.legendFirstAid = this.gettextCatalog.getString("First Aid");
        this.legendPurpleRegionalTrail = this.gettextCatalog.getString("Purple Trail");
        this.legendOrangeRegionalTrail = this.gettextCatalog.getString("Orange Trail");
        this.legendCyclingDifficulty = this.gettextCatalog.getString("Cycling technical difficulty");
        this.legendUnknownScale = this.gettextCatalog.getString("Unknown Scale");
        this.legendEasyWithDirection = this.gettextCatalog.getString("Easy");
        this.legendModerate = this.gettextCatalog.getString("Moderate");
        this.legendAdvanced = this.gettextCatalog.getString("Advanced");
        this.legendChallengingWithDirection = this.gettextCatalog.getString("Challenging");
        this.legendBicycleTrails = this.gettextCatalog.getString("Bicycle Trails");
        this.legendAreas = this.gettextCatalog.getString("Areas");
        this.legendCitySettlement = this.gettextCatalog.getString("City, Settlement");
        this.legendOrchard = this.gettextCatalog.getString("Orchard");
        this.legendVineyard = this.gettextCatalog.getString("Vineyard");
        this.legendCrop = this.gettextCatalog.getString("Crop");
        this.legendWoods = this.gettextCatalog.getString("Woods");
        this.legendGrass = this.gettextCatalog.getString("Grass");
        this.legendScrub = this.gettextCatalog.getString("Scrub");
        this.legendSand = this.gettextCatalog.getString("Sand");
        this.legendBeach = this.gettextCatalog.getString("Beach");
        this.legendCemetery = this.gettextCatalog.getString("Cemetery");
        this.legendQuarry = this.gettextCatalog.getString("Quarry");
        this.legendConstructionSite = this.gettextCatalog.getString("Construction Site");
        this.legendBench = this.gettextCatalog.getString("Bench");
        this.legendAlpineHut = this.gettextCatalog.getString("Alpine Hut");

        this.setRtl(language.rtl);
        this.gettextCatalog.setCurrentLanguage(language.code);
        this.store.dispatch(new SetLanguageAction(language));
        this.languageChanged.update(v => v + 1);
    }

    public async setLanguage(code: LanguageCode) {
        const language = AVAILABLE_LANGUAGES.find((l) => l.code === code);
        await this.setLanguageInternal(language);
    }

    public translate(word: string): string {
        return this.gettextCatalog.getString(word) || word;
    }

    public hasRtlCharacters(words: string): boolean {
        return words.match(/^[^a-zA-Z]*[\u0591-\u05F4\u0600-\u06FF]/) != null;
    }

    public getDirection(text?: string): Direction {
        if (!text) {
            return this.direction;
        }
        return this.hasRtlCharacters(text) ? "rtl" : "ltr";
    }

    public getTextAlignment(text?: string) {
        return `text-${this.getDirection(text) === "rtl" ? "right" : "left"}`;
    }

    public getImageFloat(text?: string) {
        return this.getDirection(text) === "rtl" ? "left" : "right";
    }

    public getCurrentLanguageCodeSimplified(): string {
        return this.getCurrentLanguageCode().split("-")[0];
    }

    /**
     * Use this only when the full language code is needed!
     * @returns The full language code, like en-US for example
     */
    public getCurrentLanguageCode(): string {
        return this.store.selectSnapshot((s: ApplicationState) => s.configuration).language.code;
    }

    public getResizedImageUrl(imageUrl: string, size: number) {
        if (!imageUrl) {
            return imageUrl;
        }
        const regex = /(http.*\/\/upload\.wikimedia\.org\/wikipedia\/(commons|he|en)\/)(.*\/)(.*)/;
        if (regex.test(imageUrl)) {
            const url = imageUrl.replace(regex, `$1thumb/$3$4/${size}px-$4`);
            return url.endsWith(".svg") ? url + ".png" : url;
        }
        if (imageUrl.includes("//i.imgur.com/")) {
            const split = imageUrl.split(".");
            const extenstion = split.pop();
            const prefix = split.join(".");
            return prefix + this.getImgurPostfix(size) + "." + extenstion;
        }
        if (imageUrl.startsWith(Urls.userImages)) {
            return `${imageUrl}?width=${size}`;
        }
        if (imageUrl.startsWith("File:")) {
            return `${Urls.wikimediaCommons}w/index.php?title=Special:Redirect/file/${imageUrl.replace("File:", "")}&width=${size}`;
        }
        return imageUrl;
    }

    /**
     * Whether the host of an image can send a smaller version of it. A list of images is shown only from such hosts,
     * as their full size would be too heavy to load on a slow network.
     */
    public canResizeImage(imageUrl: string): boolean {
        return imageUrl != null && this.getResizedImageUrl(imageUrl, 1) !== imageUrl;
    }

    private getImgurPostfix(size: number) {
        if (size < 200) {
            return "t";
        }
        if (size < 400) {
            return "m";
        }
        if (size < 700) {
            return "l";
        }
        return "";
    }

    public getLongDistanceUnitString(units: "metric" | "imperial") {
        const distanceUnit = units === "metric" ? "kilometer" : "mile";
        return new Intl.NumberFormat(this.getCurrentLanguageCode(), {
            style: "unit",
            unit: distanceUnit,
            unitDisplay: "short"
        }).formatToParts(1).find(part => part.type === "unit")?.value;
    }

    public getShortDistanceUnitString(units: "metric" | "imperial") {
        const distanceUnit = units === "metric" ? "meter" : "foot";
        return new Intl.NumberFormat(this.getCurrentLanguageCode(), {
            style: "unit",
            unit: distanceUnit,
            unitDisplay: "short"
        }).formatToParts(1).find(part => part.type === "unit")?.value;
    }

    public getSpeedUnitString(units: "metric" | "imperial") {
        const speedUnit = units === "metric" ? "kilometer-per-hour" : "mile-per-hour";
        return new Intl.NumberFormat(this.getCurrentLanguageCode(), {
            style: "unit",
            unit: speedUnit,
            unitDisplay: "short"
        }).formatToParts(1).find(part => part.type === "unit")?.value;
    }

    public getDateFormat() {
        return this.store.selectSnapshot((s: ApplicationState) => s.configuration).dateFormat;
    }
}
