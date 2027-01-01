import { inject, Service } from "@angular/core";
import { Store } from "@ngxs/store";
import type { DataDrivenPropertyValueSpecification, LayerSpecification, RasterLayerSpecification, RasterSourceSpecification, StyleSpecification } from "maplibre-gl";

import { MapService } from "./map.service";
import { ResourcesService } from "./resources.service";
import { FileService } from "./file.service";
import { DEFAULT_BASE_LAYERS } from "../reducers/initial-state";
import type { ApplicationState, EditableLayer, LayerData } from "../models";

/** How the tiles of a style are reached - "online-only" keeps them on the server, the others may use the device. */
export type StyleMode = "online-only" | "allow-offline" | "car";

/** The few colours a muted base map is painted in. */
type MutedPalette = {
    land: string;
    area: string;
    town: string;
    vegetation: string;
    water: string;
    line: string;
    street: string;
    track: string;
    reserve: string;
    contour: string;
    text: string;
};

@Service()
export class DefaultStyleService {
    private static indexNumber = 0;
    private static readonly MUTED_PALETTES: Record<"light" | "dark", MutedPalette> = {
        light: {
            land: "#F6F6F4", area: "#ECECE8", town: "#DAD2C7", vegetation: "#DCE9D3", water: "#D4DEE7",
            line: "#CFCFCA", street: "#BFB3A3", track: "#E6E6E1", reserve: "#8DB57A", contour: "#E6E1D8", text: "#B5AD9F"
        },
        dark: {
            land: "#1B1B1B", area: "#232323", town: "#3A352F", vegetation: "#1C2B1C", water: "#16212C",
            line: "#3C3C3C", street: "#5C5347", track: "#282828", reserve: "#44663B", contour: "#2A2A2A", text: "#5A5A5A"
        }
    };
    /** Shows the villages earlier than the map itself does, both their names and their streets */
    private static readonly MUTED_VILLAGES_MIN_ZOOM = 10;
    /** The border of the nature reserves in the hike and bike styles, filled when muted as a line looks like one of the routes */
    private static readonly RESERVE_BORDER_LAYERS = new Set<string>(["boundary-park", "park_edge-narrow"]);
    private static readonly NIGHT_LAND_COLOR = "#1B1B1B";
    private static readonly NIGHT_URBAN_COLOR = "#2B2B2B";
    private static readonly NIGHT_LANDCOVER_COLOR = "#1D2A1A";
    private static readonly NIGHT_WATER_COLOR = "#14202E";
    private static readonly NIGHT_FILL_COLORS: Record<string, string> = {
        // Hike style layer ids
        "area-residential": DefaultStyleService.NIGHT_URBAN_COLOR,
        "area-landcover-low": DefaultStyleService.NIGHT_LANDCOVER_COLOR,
        "water-area": DefaultStyleService.NIGHT_WATER_COLOR,
        // Bike style layer ids - urban / man made
        "land-residential": DefaultStyleService.NIGHT_URBAN_COLOR,
        "land-construction": DefaultStyleService.NIGHT_URBAN_COLOR,
        "land-cemetery": DefaultStyleService.NIGHT_URBAN_COLOR,
        "land-industrial": DefaultStyleService.NIGHT_URBAN_COLOR,
        "land-quarry": DefaultStyleService.NIGHT_URBAN_COLOR,
        "military_base_fill": DefaultStyleService.NIGHT_URBAN_COLOR,
        "bridge_area": DefaultStyleService.NIGHT_URBAN_COLOR,
        "breakwater": DefaultStyleService.NIGHT_URBAN_COLOR,
        // Bike style layer ids - landcover
        "land_sand": DefaultStyleService.NIGHT_LANDCOVER_COLOR,
        "land_farm": DefaultStyleService.NIGHT_LANDCOVER_COLOR,
        "land_scrub_solid": DefaultStyleService.NIGHT_LANDCOVER_COLOR,
        "land_wood_solid": DefaultStyleService.NIGHT_LANDCOVER_COLOR,
        "land_grass": DefaultStyleService.NIGHT_LANDCOVER_COLOR,
        "land_pitch": DefaultStyleService.NIGHT_LANDCOVER_COLOR,
        "land_wetland": DefaultStyleService.NIGHT_LANDCOVER_COLOR,
        "water_riverbed": DefaultStyleService.NIGHT_LANDCOVER_COLOR,
        "water_intermittent": DefaultStyleService.NIGHT_LANDCOVER_COLOR,
        // Bike style layer ids - water
        "water": DefaultStyleService.NIGHT_WATER_COLOR
    }
    // Decorative landcover pattern layers (bright sprite icons / fill patterns) that have no
    // dark equivalent - hidden altogether in night mode so they don't stay bright over the dark map.
    private static readonly NIGHT_HIDDEN_LAYERS = new Set<string>([
        "land_wood_pattern",
        "land_scrub_pattern",
        "land_orchard",
        "land_vineyard"
    ]);

    public readonly style: StyleSpecification;

    private readonly mapService = inject(MapService);
    private readonly resources = inject(ResourcesService);
    private readonly store = inject(Store);
    private readonly fileService = inject(FileService);

    constructor() {
        this.style = {
            version: 8,
            sources: {},
            layers: [],
            sprite: this.mapService.getFullUrl("content/sprite/sprite")
        };
    }

    private createPlaceholder(id: string): LayerSpecification {
        return {
            id,
            type: "circle" as const,
            source: "dummy",
            layout: { visibility: "none" as const }
        };
    }

    public getStyleWithPlaceholders(): StyleSpecification {
        const styleWithPlaceholder = { ...this.style };
        styleWithPlaceholder.sources = {
            dummy: {
                type: "geojson",
                data: {
                    type: "Feature",
                    properties: {},
                    geometry: {
                        type: "Point",
                        coordinates: [0, 0]
                    }
                }
            }
        };
        styleWithPlaceholder.layers = [
            this.createPlaceholder(this.resources.endOfBaseDrapedLayers),
            this.createPlaceholder(this.resources.endOfOverlaysDrapedLayers),
            this.createPlaceholder(this.resources.endOfRoutesDrapedLayers),
            this.createPlaceholder(this.resources.endOfDrapedLayers),
            this.createPlaceholder(this.resources.endOfBaseLayer),
            this.createPlaceholder(this.resources.endOfOverlays),
            this.createPlaceholder(this.resources.endOfClusters),
            this.createPlaceholder(this.resources.endOfRoutes)
        ];
        return styleWithPlaceholder;
    }

    /** A layer is drawn from raster tiles unless its address points at a style json. */
    public isRaster(address: string) {
        return address.match(/\.json(\?.+)?$/i) == null;
    }

    private createRasterLayer(layerData: LayerData, isVisible: boolean): StyleSpecification {
        const layerIndex = DefaultStyleService.indexNumber++;
        const rasterLayerId = `raster-layer-${layerIndex}`;
        const rasterSourceId = `raster-source-${layerIndex}`;
        let address = layerData.address;
        let scheme: "xyz" | "tms" = "xyz";
        if (layerData.address.match(/\/MapServer(\/\d+)?$/i) != null) {
            address += "/export?dpi=96&transparent=true&format=png32&bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&f=image";
        } else if (layerData.address.indexOf("{-y}") !== -1) {
            address = address.replace("{-y}", "{y}");
            scheme = "tms";
        }
        const source: RasterSourceSpecification = {
            type: "raster",
            tiles: [address],
            minzoom: Math.max(layerData.minZoom - 1, 0),
            maxzoom: layerData.maxZoom,
            scheme,
            tileSize: 256
        };
        const layer: RasterLayerSpecification = {
            id: rasterLayerId,
            type: "raster",
            source: rasterSourceId,
            layout: {
                visibility: (isVisible ? "visible" : "none") as "visible" | "none"
            },
            paint: {
                "raster-opacity": layerData.opacity || 1.0
            }
        };
        return {
            version: 8,
            sources: {
                [rasterSourceId]: source
            },
            layers: [layer]
        }
    }

    private useSliceQuery(styleJson: StyleSpecification) {
        for (const source of Object.values(styleJson.sources)) {
            if (source.type === "vector") {
                delete source.url;
                source.tiles[0] += "?use=slice";
            }
            if (source.type === "raster-dem") {
                delete source.url;
                source.tiles[0] += "?use=slice";
            }
        }
    }

    private useSliceProtocol(styleJson: StyleSpecification) {
        for (const source of Object.values(styleJson.sources)) {
            if (source.type === "vector") {
                delete source.url;
                source.tiles[0] = source.tiles[0].replace("https://", "slice://");
            }
            if (source.type === "raster-dem") {
                delete source.url;
                source.tiles[0] = source.tiles[0].replace("https://", "slice://");
            }
        }
    }

    private useContourProtocol(styleJson: StyleSpecification, units: "metric" | "imperial", isBuiltInBaseLayer: boolean) {
        if (!isBuiltInBaseLayer || styleJson.sources["Contour"]?.type !== "vector") {
            return;
        }
        const contourSource = styleJson.sources["Contour"];
        const multiplier = units === "metric" ? 1 : 3.28084;
        const thresholds = units === "metric" ? "9*500*2500~10*200*1000~11*100*500~12*50*250~13*20*100~14*10*50" : "9*1000*5000~10*500*2500~11*200*1000~12*100*500~13*40*200~14*20*100";
        delete contourSource.url;
        contourSource.tiles[0] = `dem-contour://{z}/{x}/{y}?contourLayer=contours&elevationKey=ele&levelKey=level&multiplier=${multiplier}&overzoom=1&thresholds=${thresholds}`
        contourSource.maxzoom = 16;
    }

    /**
     * Reads the hillshade from the higher zooms of the DEM. It is not set in the style on the server since older
     * versions of the app take a tile the DEM does not have for being offline.
     */
    private useDemMaxZoom(styleJson: StyleSpecification) {
        for (const source of Object.values(styleJson.sources)) {
            if (source.type === "raster-dem") {
                source.maxzoom = MapService.DEM_MAX_ZOOM;
            }
        }
    }

    private useContourQuery(styleJson: StyleSpecification, units: "metric" | "imperial", isBuiltInBaseLayer: boolean) {
        if (!isBuiltInBaseLayer || styleJson.sources["Contour"]?.type !== "vector") {
            return;
        }
        const contourSource = styleJson.sources["Contour"];
        contourSource.tiles[0] += `&contour=${units}`;
        contourSource.maxzoom = 16;
    }

    private applyNightModeIfNeeded(styleJson: StyleSpecification): void {
        const theme = this.store.selectSnapshot((s: ApplicationState) => s.inMemoryState.effectiveTheme);
        if (theme !== "dark") {
            return;
        }
        for (const layer of styleJson.layers) {
            if (layer.type === "background") {
                layer.paint["background-color"] = DefaultStyleService.NIGHT_LAND_COLOR;
            }
            if (DefaultStyleService.NIGHT_HIDDEN_LAYERS.has(layer.id)) {
                layer.layout = { ...layer.layout, visibility: "none" };
                continue;
            }
            if (layer.type !== "fill" ||
                !layer.paint ||
                !(layer.id in DefaultStyleService.NIGHT_FILL_COLORS) ||
                !("fill-color" in layer.paint)) {
                continue;
            }
            layer.paint["fill-color"] = DefaultStyleService.NIGHT_FILL_COLORS[layer.id];
            // Drop any pattern so the dark fill-color is actually rendered instead of the bright sprite pattern.
            delete layer.paint["fill-pattern"];
        }
    }

    /**
     * Repaints the base map in a few pale colours, Positron like, so lines drawn on top of it stand out. What only makes
     * sense in the colours of the map is hidden, such as the trail colours, the road shields and the patterns. The casing of
     * the streets is widened to the colour of a town, as many a town has no residential area in OSM and only its streets
     * show where it is. Only the waterways keep their dashes, which tell the seasonal streams from the others.
     */
    private applyMutedColors(styleJson: StyleSpecification): void {
        const theme = this.store.selectSnapshot((s: ApplicationState) => s.inMemoryState.effectiveTheme);
        const palette = DefaultStyleService.MUTED_PALETTES[theme === "dark" ? "dark" : "light"];
        for (const layer of styleJson.layers) {
            const sourceLayer = "source-layer" in layer ? layer["source-layer"] : undefined;
            if (sourceLayer === "trail" || sourceLayer === "trail_name" || layer.id.startsWith("shield")) {
                layer.layout = { ...layer.layout, visibility: "none" };
                continue;
            }
            switch (layer.type) {
                case "background":
                    layer.paint = { ...layer.paint, "background-color": palette.land };
                    break;
                case "fill":
                    if (layer.paint != null && "fill-pattern" in layer.paint) {
                        layer.layout = { ...layer.layout, visibility: "none" };
                        break;
                    }
                    layer.paint = { ...layer.paint, "fill-color": sourceLayer === "water" ? palette.water : this.getMutedAreaColor(palette) };
                    delete layer.paint["fill-outline-color"];
                    break;
                case "fill-extrusion":
                    layer.paint = { ...layer.paint, "fill-extrusion-color": palette.area };
                    break;
                case "hillshade":
                    layer.paint = { ...layer.paint, "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 6, 0, 15, 0.15] };
                    break;
                case "line":
                    if (layer.id === "casing-minor") {
                        layer.minzoom = DefaultStyleService.MUTED_VILLAGES_MIN_ZOOM;
                        layer.paint = { "line-color": palette.town, "line-width": ["interpolate", ["exponential", 2], ["zoom"], 10, 2.5, 14, 40] };
                        break;
                    }
                    if (DefaultStyleService.RESERVE_BORDER_LAYERS.has(layer.id)) {
                        Object.assign(layer, { type: "fill", layout: {}, paint: { "fill-color": palette.reserve, "fill-opacity": 0.25 } });
                        break;
                    }
                    if (sourceLayer === "park" || /casing|box|-left/.test(layer.id) || (layer.paint != null && "line-pattern" in layer.paint)) {
                        layer.layout = { ...layer.layout, visibility: "none" };
                        break;
                    }
                    layer.paint = { ...layer.paint, "line-color": this.getMutedLineColor(sourceLayer, palette) };
                    if (sourceLayer !== "waterway") {
                        delete layer.paint["line-dasharray"];
                    }
                    delete layer.paint["line-offset"];
                    break;
                case "symbol":
                    if (layer.layout?.["symbol-placement"] === "line" && "icon-image" in layer.layout && !("text-field" in layer.layout)) {
                        layer.layout = { ...layer.layout, visibility: "none" };
                    } else if (sourceLayer === "contours") {
                        layer.paint = { ...layer.paint, "text-color": palette.text };
                    } else if (layer.id === "place-village") {
                        layer.minzoom = DefaultStyleService.MUTED_VILLAGES_MIN_ZOOM;
                        layer.layout = { ...layer.layout, "text-size": ["interpolate", ["linear"], ["zoom"], 10, 13, 13, 18] };
                    }
                    break;
            }
        }
    }

    /** Tells the towns from the forests around them, which is what places a route on the map, and leaves the fields as plain land. */
    private getMutedAreaColor(palette: MutedPalette): DataDrivenPropertyValueSpecification<string> {
        return ["match", ["get", "class"],
            ["residential", "commercial", "industrial"], palette.town,
            ["wood", "grass"], palette.vegetation,
            ["farmland", "orchard"], palette.land,
            palette.area];
    }

    private getMutedLineColor(sourceLayer: string, palette: MutedPalette): DataDrivenPropertyValueSpecification<string> {
        switch (sourceLayer) {
            case "waterway":
                return palette.water;
            case "contours":
                return palette.contour;
            case "transportation":
                return ["match", ["get", "class"], ["minor", "service"], palette.street, ["track", "path"], palette.track, palette.line];
            default:
                return palette.line;
        }
    }

    public async getSourcesAndLayers(layerData: EditableLayer, isVisible: boolean, mode: StyleMode, muted = false): Promise<StyleSpecification> {
        if (this.isRaster(layerData.address)) {
            return this.createRasterLayer(layerData, isVisible);
        } else {
            const isBuiltInBaseLayer = DEFAULT_BASE_LAYERS.some(l => l.key === layerData.key);
            const language = this.resources.getCurrentLanguageCodeSimplified();
            const units = this.store.selectSnapshot((s: ApplicationState) => s.configuration.units);

            let styleAsText = await this.fileService.getStyleJsonContent(layerData.address, isBuiltInBaseLayer);
            styleAsText = styleAsText.replace(/name:he/g, `name:${language}`);
            styleAsText = styleAsText.replaceAll("Open Sans", "Noto Sans");
            if (units === "imperial") {
                styleAsText = styleAsText.replaceAll("1.0000000", "3.28084");
            }
            const styleJson = JSON.parse(styleAsText) as StyleSpecification;
            if (isBuiltInBaseLayer) {
                this.useDemMaxZoom(styleJson);
            }
            switch (mode) {
                case "online-only":
                    this.useContourProtocol(styleJson, units, isBuiltInBaseLayer);
                    if (muted && isBuiltInBaseLayer) {
                        this.applyMutedColors(styleJson);
                    } else {
                        this.applyNightModeIfNeeded(styleJson);
                    }
                    break;
                case "allow-offline":
                    if (isBuiltInBaseLayer) {
                        this.useSliceProtocol(styleJson);
                    }
                    this.useContourProtocol(styleJson, units, isBuiltInBaseLayer);
                    this.applyNightModeIfNeeded(styleJson);
                    break;
                case "car":
                    if (isBuiltInBaseLayer) {
                        this.useSliceQuery(styleJson);
                        this.useContourQuery(styleJson, units, isBuiltInBaseLayer);
                    }
                    break;
            }
            return styleJson;
        }
    }
}
