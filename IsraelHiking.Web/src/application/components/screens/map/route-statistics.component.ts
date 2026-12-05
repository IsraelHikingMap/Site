import { Component, ViewEncapsulation, OnInit, ElementRef, ChangeDetectorRef, DestroyRef, inject, viewChild, signal, computed } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { NgClass } from "@angular/common";
import { Dir } from "@angular/cdk/bidi";
import { MatTooltip } from "@angular/material/tooltip";
import { MatIconButton } from "@angular/material/button";
import { MatMenu, MatMenuItem, MatMenuTrigger } from "@angular/material/menu";
import { SourceDirective, GeoJSONSourceComponent, LayerComponent } from "@maplibre/ngx-maplibre-gl";
import { interval, switchMap, distinctUntilChanged, EMPTY } from "rxjs";
import { regressionLoess } from "d3-regression";
import { LineLayerSpecification } from "maplibre-gl";
import { Store } from "@ngxs/store";
import * as d3 from "d3";
import type { Selection, ScaleContinuousNumeric, ZoomTransform } from "d3";
import type { Immutable } from "immer";

import { DistancePipe } from "../../../pipes/distance.pipe";
import { AnalyticsDirective } from "../../../directives/analytics.directive";
import { SelectedRouteService } from "../../../services/selected-route.service";
import { ResourcesService } from "../../../services/resources.service";
import { RouteStatisticsService, RouteStatistics, RouteStatisticsPoint } from "../../../services/route-statistics.service";
import { CancelableTimeoutService } from "../../../services/cancelable-timeout.service";
import { SidebarService } from "../../../services/sidebar.service";
import { SpatialHelper } from "../../../services/spatial.helper";
import { GeoLocationService } from "../../../services/geo-location.service";
import { PaceCalculatorService } from "../../../services/pace-calculator.service";
import { ToggleIsShowKmMarkersAction, ToggleIsShowSlopeAction } from "../../../reducers/configuration.reducer";
import type { LatLngAltTime, ApplicationState, RouteData } from "../../../models";

declare type DragState = "start" | "drag" | "none";

interface IMargin {
    top: number;
    bottom: number;
    left: number;
    right: number;
}

/** The route the chart and its map layers show, see getRouteForChart */
interface RouteForChart {
    routeData?: Immutable<RouteData>;
    /** Whether routeData is the route closest to the current location rather than the selected one */
    isClosestToGps?: boolean;
    latlngs: Immutable<LatLngAltTime[]>;
    color: string;
    weight: number;
}

interface IChartSubRouteRange {
    xStart: number;
    xEnd: number;
    rangeSelectionSource: GeoJSON.FeatureCollection<GeoJSON.LineString>;
}

interface IChartElements {
    svg?: Selection<SVGSVGElement, unknown, null, undefined>;
    chartArea?: Selection<SVGGElement, unknown, null, undefined>;
    chartClipArea?: Selection<SVGSVGElement, unknown, null, undefined>;
    path?: Selection<SVGPathElement, unknown, null, undefined>;
    hoverGroup?: Selection<SVGGElement, unknown, null, undefined>;
    dragSelectionRect?: Selection<SVGRectElement, unknown, null, undefined>;
    locationGroup?: Selection<SVGGElement, unknown, null, undefined>;
    xScale?: ScaleContinuousNumeric<number, number>;
    xScaleOriginal?: ScaleContinuousNumeric<number, number>;
    yScale?: ScaleContinuousNumeric<number, number>;
    slopeLinearGradient?: Selection<SVGLinearGradientElement, unknown, null, undefined>;
    zoomTransform?: ZoomTransform;
    margin: IMargin;
    width?: number;
    height?: number;
    dragState?: DragState;
}

@Component({
    selector: "route-statistics",
    templateUrl: "./route-statistics.component.html",
    styleUrls: ["./route-statistics.component.scss"],
    encapsulation: ViewEncapsulation.None,
    imports: [Dir, NgClass, MatTooltip, MatIconButton, AnalyticsDirective, MatMenu, MatMenuItem, MatMenuTrigger, SourceDirective, GeoJSONSourceComponent, LayerComponent, DistancePipe]
})
export class RouteStatisticsComponent implements OnInit {
    private static readonly HOVER_BOX_PADDING = 10;
    private static readonly MAX_SLOPE = 20;

    public readonly length = signal(0);
    public readonly gain = signal(0);
    public readonly loss = signal(0);
    public readonly duration = signal("--:--");
    public readonly durationUnits = signal("");
    public readonly averageSpeed = signal<number | null>(null);
    public readonly currentSpeed = signal<number | null>(null);
    public readonly remainingDistance = signal(0);
    public readonly traveledDistance = signal(0);
    public readonly ETA = signal("--:--");
    public readonly isKmMarkersOn = signal(false);
    public readonly isSlopeOn = signal(false);
    public readonly isExpanded = signal(false);
    public readonly isTable = signal(false);
    public readonly isOpen = signal(false);
    public readonly isFollowing = signal(false);
    public readonly kmMarkersSource = signal<GeoJSON.FeatureCollection<GeoJSON.Point>>({
        type: "FeatureCollection",
        features: []
    });
    public readonly chartHoverSource = signal<GeoJSON.FeatureCollection<GeoJSON.Point>>({
        type: "FeatureCollection",
        features: []
    });
    public readonly slopeRouteSource = signal<GeoJSON.FeatureCollection<GeoJSON.LineString>>({
        type: "FeatureCollection",
        features: []
    });
    public readonly subRouteRange = signal<IChartSubRouteRange>(null);
    public readonly slopeRoutePaint = signal<LineLayerSpecification["paint"]>({});

    public readonly speedUnitString = computed(() => this.resources.getSpeedUnitString(this.configurationUnits()));

    public readonly lineChartContainer = viewChild<ElementRef>("lineChartContainer");

    private statistics: RouteStatistics;
    private readonly chartElements: IChartElements = {
        margin: { top: 10, right: 10, bottom: 40, left: 50 },
        zoomTransform: d3.zoomIdentity
    };
    private zoom = 7;
    private routeColor: string;
    private heading: number | null = null;

    public readonly resources = inject(ResourcesService);
    private readonly changeDetectorRef = inject(ChangeDetectorRef);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly routeStatisticsService = inject(RouteStatisticsService);
    private readonly paceCalculatorService = inject(PaceCalculatorService);
    private readonly cancelableTimeoutService = inject(CancelableTimeoutService);
    private readonly sidebarService = inject(SidebarService);
    private readonly store = inject(Store);
    private readonly destroyRef = inject(DestroyRef);

    public isVisible = this.store.selectSignal((state: ApplicationState) => state.recordedRouteState.isRecording || state.routes.present.length > 0);
    /** Whether the chart is on screen, for the map controls that have to make room for it. */
    public readonly isChartShown = computed(() => this.isVisible() && this.isOpen());
    private readonly configurationUnits = this.store.selectSignal((state: ApplicationState) => state.configuration.units);

    constructor() {
        this.store.select((state: ApplicationState) => state.locationState.zoom).pipe(takeUntilDestroyed()).subscribe((zoom) => {
            this.zoom = zoom;
            if (this.isKmMarkersOn()) {
                this.updateKmMarkers();
            }
        });
        this.sidebarService.sideBarStateChanged.pipe(takeUntilDestroyed()).subscribe(() => {
            this.redrawChart();
        });
        this.selectedRouteService.selectedRouteHover.pipe(takeUntilDestroyed()).subscribe(this.onSelectedRouteHover);
    }

    private setViewStatisticsValues(statistics: RouteStatistics): void {
        if (statistics == null) {
            this.length.set(0);
            this.gain.set(0);
            this.loss.set(0);
            this.remainingDistance.set(0);
            this.traveledDistance.set(0);
            this.averageSpeed.set(null);
            this.updateDurationString(null);
            this.ETA.set("--:--");
        } else {
            this.length.set(statistics.length);
            this.gain.set(statistics.gain);
            this.loss.set(statistics.loss);
            this.remainingDistance.set(statistics.remainingDistance);
            this.averageSpeed.set(statistics.averageSpeed);
            this.traveledDistance.set(statistics.traveledDistance);
            this.updateDurationString(statistics.duration);
            this.updateETAString();
        }
    }

    private updateDurationString(duration: number) {
        if (!duration) {
            this.duration.set("--:--");
            this.durationUnits.set("");
        } else {
            const HOUR = 60 * 60;
            const MINUTE = 60;
            if (duration > HOUR) {
                const hours = Math.floor(duration / (HOUR));
                const minutes = Math.floor((duration % (HOUR)) / MINUTE);
                this.duration.set(this.toTwoDigits(hours) + ":" + this.toTwoDigits(minutes));
                this.durationUnits.set(this.resources.hourUnit);
            } else {
                const minutes = Math.floor(duration / MINUTE);
                const seconds = Math.floor(duration % MINUTE);
                this.duration.set(this.toTwoDigits(minutes) + ":" + this.toTwoDigits(seconds));
                this.durationUnits.set(this.resources.minuteUnit);
            }
        }
    }

    private updateETAString() {
        const remainingTimeInSeconds = this.paceCalculatorService.getRemainingTimeInSeconds(this.statistics.remainingDistance);
        if (remainingTimeInSeconds == null) {
            this.ETA.set("--:--");
            return;
        }
        const finishDate = new Date(new Date().getTime() + remainingTimeInSeconds * 1000);
        this.ETA.set(this.toTwoDigits(finishDate.getHours()) + ":" + this.toTwoDigits(finishDate.getMinutes()));
    }

    private toTwoDigits(value: number): string {
        let str = value.toString();
        if (str.length === 1) {
            str = `0${str}`;
        }
        return str;
    }

    public async ngOnInit() {
        this.store.select((state: ApplicationState) => state.routes.present).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.routeChanged();
        });
        this.store.select((state: ApplicationState) => state.routeEditingState.selectedRouteId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.routeChanged();
        });
        this.store.select((state: ApplicationState) => state.configuration.language).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.redrawChart();
        });
        this.store.select((state: ApplicationState) => state.configuration.units).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.redrawChart();
            this.updateKmMarkers();
        });
        this.store.select((state: ApplicationState) => state.gpsState.currentPosition).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(p => {
            this.onGeolocationChanged(p);
        });
        this.store.select((state: ApplicationState) => state.configuration.isShowSlope).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(showSlope => {
            this.isSlopeOn.set(showSlope);
            this.redrawChart();
            this.updateSlopeRoute();
        });
        this.store.select((state: ApplicationState) => state.configuration.isShowKmMarker).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(showKmMarkers => {
            this.isKmMarkersOn.set(showKmMarkers);
            this.updateKmMarkers();
        });
        this.routeChanged();
        this.store.select((s: ApplicationState) => s.recordedRouteState.isRecording).pipe(
            distinctUntilChanged(),
            switchMap(isRecording => isRecording ? interval(1000) : EMPTY),
            takeUntilDestroyed(this.destroyRef)
        ).subscribe(() => {
            const recordedRouteState = this.store.selectSnapshot((s: ApplicationState) => s.recordedRouteState);
            const recordingStartTime = new Date(recordedRouteState.route.latlngs[0].timestamp).getTime();
            this.updateDurationString((new Date().getTime() - recordingStartTime) / 1000);
        });
    }

    public changeState(state: string) {
        switch (state) {
            case "table":
                if (this.isTable()) {
                    this.toggle();
                } else {
                    this.isTable.set(true);
                }
                break;
            case "graph":
                if (!this.isTable()) {
                    this.toggle();
                } else {
                    this.isTable.set(false);
                    this.redrawChart();
                }
        }
    }

    public isSidebarVisible() {
        return this.sidebarService.isSidebarOpen();
    }

    public toggle(): void {
        this.isOpen.set(!this.isOpen());
        if (this.isOpen()) {
            this.redrawChart();
        } else {
            this.clearSubRouteSelection();
        }
    }

    private routeChanged() {
        this.hideLocationGroup();
        this.onRouteDataChanged();
    }

    private readonly onRouteDataChanged = () => {
        const route = this.getRouteForChart();
        this.updateStatistics(route);
        this.updateKmMarkers(route);
        this.updateSlopeRoute(route);
        if (!route) {
            this.setDataToChart([]);
            return;
        }
        if (!this.isOpen()) {
            return;
        }
        this.clearSubRouteSelection();
        this.setRouteColorToChart();
        this.setDataToChart(this.getDataFromStatistics());
        this.refreshLocationGroup();
    };

    public redrawChart() {
        this.changeDetectorRef.detectChanges();
        if (!this.isOpen()) {
            return;
        }
        if (!(this.lineChartContainer()?.nativeElement)) {
            return;
        }

        this.routeColor = "black";
        this.updateStatistics();
        this.initChart();
        this.createChartAxis();
        this.addChartPath();
        this.addChartDragGroup();
        this.addChartLocationGroup();
        this.addChartHoverGroup();
        this.addEventsSupport();
        // must be last
        this.setRouteColorToChart();
        this.setDataToChart(this.getDataFromStatistics());
        this.refreshLocationGroup();
        this.updateSubRouteSelectionOnChart();
    }

    private hideChartHover() {
        this.chartElements.hoverGroup.style("display", "none");
        this.chartHoverSource.set({
            type: "FeatureCollection",
            features: []
        });
    }

    private showChartHover(point: RouteStatisticsPoint) {
        if (!point) {
            this.hideChartHover();
            return;
        }
        const chartXCoordinate = this.chartElements.xScale(point.coordinate[0]);
        const chartYCoordinate = this.chartElements.yScale(point.coordinate[1]);
        this.chartElements.hoverGroup.style("display", null);
        this.chartElements.hoverGroup.attr("transform", `translate(${chartXCoordinate}, 0)`);
        this.chartElements.hoverGroup.selectAll("circle").attr("cy", chartYCoordinate);
        this.buildAllTextInHoverBox(point);
        const boxWidth = this.fitHoverBoxToText();
        const safeDistance = 20;
        let boxPosition = safeDistance;
        if (chartXCoordinate + 40 > +this.chartElements.svg.attr("width") / 2) {
            boxPosition = -boxWidth - safeDistance;
        }
        this.chartElements.hoverGroup.select("g").attr("transform", `translate(${boxPosition}, 0)`);
        this.updatePointOnMap(point);
    }

    private updatePointOnMap(point: RouteStatisticsPoint) {
        this.chartHoverSource.set({
            type: "FeatureCollection",
            features: [{
                type: "Feature",
                properties: { color: this.routeColor },
                geometry: {
                    type: "Point",
                    coordinates: [point.latlng.lng, point.latlng.lat]
                }
            }]
        });
    }

    private readonly onMouseDown = (e: Event) => {
        this.chartElements.dragState = "start";
        this.subRouteRange.set({
            xStart: this.getMouseOrTouchChartXPosition(e),
            xEnd: null,
            rangeSelectionSource: { type: "FeatureCollection", features: [] }
        });
    };

    private readonly onMouseMove = (e: Event) => {
        e.stopPropagation();
        const xPosition = this.getMouseOrTouchChartXPosition(e);
        const point = this.routeStatisticsService.interpolateStatistics(this.statistics, xPosition);
        if (this.chartElements.dragState === "none") {
            this.showChartHover(point);
            this.updateSubRouteSelectionOnChart();
            return;
        }
        if (this.chartElements.dragState === "start") {
            this.chartElements.dragState = "drag";
        }
        if (this.chartElements.dragState === "drag") {
            this.subRouteRange.update(r => ({ ...r, xEnd: xPosition }));
            this.updateRangeSelectionSource(point);
            this.updateSubRouteSelectionOnChart();
            this.hideChartHover();
            this.updatePointOnMap(point);
        }
    };

    /**
     * This updates the source that shows the line on the map when selecting a sub range
     * @param point 
     */
    private updateRangeSelectionSource(point: RouteStatisticsPoint) {
        const latlngs = this.getRouteForChart() ? this.getRouteForChart().latlngs : [];
        let endPoint = point;
        let startPoint = this.routeStatisticsService.interpolateStatistics(this.statistics, this.subRouteRange().xStart);
        if (this.subRouteRange().xStart > this.subRouteRange().xEnd) {
            endPoint = startPoint;
            startPoint = point;
        }
        const statistics = this.routeStatisticsService.getStatisticsByRange(latlngs, startPoint, endPoint);
        this.subRouteRange.update(r => ({
            ...r,
            rangeSelectionSource: {
                type: "FeatureCollection",
                features: [{
                    type: "Feature",
                    properties: {},
                    geometry: {
                        type: "LineString",
                        coordinates: statistics.points.map(p => [p.latlng.lng, p.latlng.lat])
                    }
                }]
            }
        }));
    }

    private onMouseUp() {
        if (this.chartElements.dragState === "drag") {
            this.chartElements.dragState = "none";
            return;
        }
        // click
        this.chartElements.dragState = "none";
        this.clearSubRouteSelection();
        this.cancelableTimeoutService.setTimeoutByName(() => {
            this.hideChartHover();
        }, 2000, "clickOnChart");
    }

    private initChart() {
        this.chartElements.margin.right = 10;
        this.chartElements.svg = d3.select(this.lineChartContainer().nativeElement).select("svg");
        this.chartElements.svg.html("");
        if (typeof window === "undefined") {
            return;
        }
        const windowStyle = window.getComputedStyle(this.lineChartContainer().nativeElement);
        const width = +windowStyle.width.replace("px", "");
        const height = +windowStyle.height.replace("px", "");
        this.chartElements.svg.attr("height", height);
        this.chartElements.svg.attr("width", width);
        this.chartElements.width = width - this.chartElements.margin.left - this.chartElements.margin.right;
        this.chartElements.height = height - this.chartElements.margin.top - this.chartElements.margin.bottom;
        this.chartElements.chartArea = this.chartElements.svg.append<SVGGElement>("g")
            .attr("class", "chart-area")
            .attr("transform", `translate(${this.chartElements.margin.left},${this.chartElements.margin.top})`);
        this.chartElements.chartClipArea = this.chartElements.chartArea.append("svg")
            .attr("class", "chart-clip-viewport")
            .attr("width", this.chartElements.width)
            .attr("height", this.chartElements.height)
            .attr("overflow", "hidden");
        this.chartElements.xScale = d3.scaleLinear().range([0, this.chartElements.width]);
        this.chartElements.xScaleOriginal = d3.scaleLinear().range([0, this.chartElements.width]);
        this.chartElements.yScale = d3.scaleLinear().range([this.chartElements.height, 5]);
        this.chartElements.dragState = "none";
        this.chartElements.zoomTransform = d3.zoomIdentity;
    }

    private createChartAxis() {
        this.chartElements.chartArea.append("g")
            .attr("class", "x-axis")
            .attr("transform", `translate(0,${this.chartElements.height})`)
            .call(d3.axisBottom(this.chartElements.xScale).ticks(5))
            .append("text")
            .attr("text-anchor", "middle")
            .attr("transform", `translate(${this.chartElements.width / 2},30)`)
            .attr("dir", this.resources.direction)
            .text(`${this.resources.distance} (${this.getDistanceUnitText()})`)
            .select(".domain")
            .remove();

        this.chartElements.chartArea.append("g")
            .attr("class", "y-axis")
            .call(d3.axisLeft(this.chartElements.yScale).ticks(5))
            .append("text")
            .attr("transform", `translate(-30, ${this.chartElements.height / 2}) rotate(-90)`)
            .attr("text-anchor", "middle")
            .attr("dir", this.resources.direction)
            .text(`${this.resources.elevation} (${this.getElevationUnitText()})`);
    }

    private addChartPath() {
        this.chartElements.slopeLinearGradient = this.chartElements.chartClipArea.append("defs")
            .append("linearGradient")
            .attr("id", "slope-gradient")
            .attr("gradientUnits", "userSpaceOnUse")
            .attr("x1", 0).attr("x2", this.chartElements.width)
            .attr("y1", 0).attr("y2", 0);

        this.chartElements.chartClipArea.append<SVGPathElement>("path")
            .attr("class", "slope-area")
            .attr("stroke", "none");

        this.chartElements.path = this.chartElements.chartClipArea.append<SVGPathElement>("path")
            .attr("class", "line")
            .attr("fill", "none")
            .attr("stroke-linejoin", "round")
            .attr("stroke-linecap", "round")
            .attr("stroke-width", 2.5);
    }

    private addChartDragGroup() {
        const dragSelectionGroup = this.chartElements.chartClipArea.append("g")
            .attr("class", "drag-selection-group");

        this.chartElements.dragSelectionRect = dragSelectionGroup.append("rect")
            .attr("height", this.chartElements.height)
            .attr("width", 0)
            .attr("x", 0)
            .attr("fill", "gray")
            .attr("opacity", 0.4)
            .style("pointer-events", "none")
            .style("display", "none");
    }

    private addChartLocationGroup() {
        this.chartElements.locationGroup = this.chartElements.chartArea.append("g")
            .attr("class", "location-group")
            .style("display", "none");

        this.chartElements.locationGroup.append("circle")
            .attr("class", "location-circle")
            .attr("cx", 0)
            .attr("cy", 0)
            .attr("r", 5)
            .attr("fill", "none")
            .attr("stroke-width", 3)
            .attr("stroke", this.resources.recordedRouteColor);

        this.chartElements.locationGroup.append("line")
            .attr("class", "location-line")
            .attr("y1", 0)
            .attr("x1", 0)
            .attr("x2", 0)
            .attr("y2", this.chartElements.height)
            .attr("stroke", this.resources.recordedRouteColor)
            .attr("stroke-width", 2);
    }

    private addChartHoverGroup() {
        this.chartElements.hoverGroup = this.chartElements.chartArea.append("g")
            .attr("class", "hover-group")
            .style("display", "none");
        this.chartElements.hoverGroup.append("line")
            .attr("class", "hover-line")
            .attr("y1", 0)
            .attr("x1", 0)
            .attr("x2", 0)
            .attr("y2", this.chartElements.height)
            .attr("stroke-width", 1);

        this.chartElements.hoverGroup.append("circle")
            .attr("class", "circle-point")
            .attr("cx", 0)
            .attr("cy", 0)
            .attr("r", 3);

        this.chartElements.hoverGroup.append("circle")
            .attr("class", "circle-point-aura")
            .attr("cx", 0)
            .attr("cy", 0)
            .attr("r", 5)
            .attr("fill", "none")
            .attr("stroke-width", 1);

        this.chartElements.hoverGroup.append("g")
            .append("rect")
            .attr("class", "hover-box")
            .attr("x", 0)
            .attr("y", 0)
            .attr("height", 70)
            .attr("rx", 10)
            .attr("fill-opacity", "0.95");
    }

    private createZoomBehavior(): d3.ZoomBehavior<SVGRectElement, unknown> {
        return d3.zoom<SVGRectElement, unknown>()
            .scaleExtent([1, 50])
            .translateExtent([[0, 0], [this.chartElements.width, this.chartElements.height]])
            .extent([[0, 0], [this.chartElements.width, this.chartElements.height]])
            .filter((event: Event) => {
                if (event.type === "wheel") { return true; }
                if (this.isTouchEvent(event)) {
                    return event.touches.length === 2;
                }
                return false;
            })
            .on("zoom", (event: d3.D3ZoomEvent<SVGRectElement, unknown>) => {
                this.chartElements.zoomTransform = event.transform;
                const data = this.getDataFromStatistics();
                this.setDataToChart(data, 0);

                this.refreshLocationGroup();
                this.updateSubRouteSelectionOnChart();
                this.hideChartHover();
            });
    }

    private addEventsSupport() {
        this.chartElements.chartArea.append("rect")
            .attr("class", "event-capture")
            .attr("width", this.chartElements.width)
            .attr("height", this.chartElements.height)
            .style("fill", "none")
            .style("stroke", "none")
            .style("-moz-user-select", "none")
            .style("pointer-events", "all")
            .on("mousedown touchstart", (e: Event) => {
                // Only start drag selection for single touch / mouse
                if (this.isTouchEvent(e) && e.touches.length !== 1) { return; }
                this.onMouseDown(e);
            })
            .on("mousemove touchmove", (e: Event) => {
                // Only handle hover/drag for single touch / mouse
                if (this.isTouchEvent(e) && e.touches.length !== 1) {
                    this.subRouteRange.set(null);
                    this.chartElements.dragState = "none";
                    return;
                }
                this.onMouseMove(e);
            })
            .on("mouseup touchend", () => {
                this.onMouseUp();
            })
            .on("mouseout", () => {
                this.hideChartHover();
            })
            .call(this.createZoomBehavior());
    }

    private buildAllTextInHoverBox(point: RouteStatisticsPoint) {
        this.chartElements.hoverGroup.selectAll("text").remove();
        const units = this.store.selectSnapshot((state: ApplicationState) => state.configuration.units);
        const distanceText = (point.coordinate[0] / (units === "metric" ? 1 : 1.60934)).toFixed(2);
        const elevationText = (point.coordinate[1] * (units === "metric" ? 1 : 3.28084)).toFixed(0);
        this.createHoverBoxText(this.resources.distance, distanceText, " " + this.getDistanceUnitText(), 20);
        this.createHoverBoxText(this.resources.elevation, elevationText, " " + this.getElevationUnitText(), 40, true);
        if (this.resources.direction === "rtl") {
            // the following is a hack due to bad svg presentation...
            this.createHoverBoxText(this.resources.slope, Math.abs(point.slope).toFixed(0) + "%", point.slope < 0 ? "-" : "", 60);
        } else {
            this.createHoverBoxText(this.resources.slope, point.slope.toFixed(0) + "%", "", 60);
        }

    }

    /**
     * Sizes the hover box to its widest line, since the labels' length depends on the language.
     * In RTL the lines are anchored to the box's right edge, which is only known once they are measured.
     */
    private fitHoverBoxToText(): number {
        const padding = RouteStatisticsComponent.HOVER_BOX_PADDING;
        const texts = this.chartElements.hoverGroup.selectAll<SVGTextElement, unknown>("text");
        const width = Math.max(...texts.nodes().map(t => t.getComputedTextLength())) + 2 * padding;
        this.chartElements.hoverGroup.select(".hover-box").attr("width", width);
        texts.attr("x", this.resources.direction === "rtl" ? width - padding : padding);
        return width;
    }

    private createHoverBoxText(title: string, value: string, units: string, y: number, useBidi = false) {
        const text = this.chartElements.hoverGroup.select("g")
            .append("text")
            .attr("y", y)
            .attr("text-anchor", "start")
            .attr("direction", this.resources.direction)
            .style("-webkit-user-select", "none")
            .style("-moz-user-select", "none")
            .style("-ms-user-select", "none")
            .style("pointer-events", "none");
        text.append("tspan")
            .text(`${title}: `);
        const valueSpan = text.append("tspan");
        if (useBidi) {
            valueSpan.attr("unicode-bidi", "embed").attr("direction", "ltr");
        }
        valueSpan.text(value);
        text.append("tspan")
            .text(units);
    }

    private setRouteColorToChart() {
        this.chartElements.path.attr("stroke", this.routeColor);
        this.chartElements.hoverGroup.select(".circle-point").attr("fill", this.routeColor);
        this.chartElements.hoverGroup.select(".circle-point-aura").attr("stroke", this.routeColor);
    }

    private setDataToChart(data: [number, number][], duration = 1000) {
        if (!this.isOpen()) {
            return;
        }
        const chartTransition = this.chartElements.chartArea.transition();

        this.chartElements.xScaleOriginal.domain([d3.min(data, d => d[0]), d3.max(data, d => d[0])]);
        this.chartElements.xScale = this.chartElements.zoomTransform
            ? this.chartElements.zoomTransform.rescaleX(this.chartElements.xScaleOriginal)
            : this.chartElements.xScaleOriginal;

        this.chartElements.yScale.domain([d3.min(data, d => d[1]), d3.max(data, d => d[1])]);
        const line = d3.line()
            .curve(d3.curveCatmullRom)
            .x(d => this.chartElements.xScale(d[0]))
            .y(d => this.chartElements.yScale(d[1]));
        const visibleData = this.resampleToChartResolution(data, d => d[0], d => d[1], this.chartElements.xScale.domain());
        this.chartElements.chartArea.select(".line").attr("d", line(visibleData));

        const units = this.store.selectSnapshot((state: ApplicationState) => state.configuration.units);
        const kmToDistance = units === "imperial" ? 1.60934 : 1;
        const distanceScale = d3.scaleLinear()
            .domain(this.chartElements.xScale.domain().map(d => d / kmToDistance));
        const distanceTicks = distanceScale.ticks(5);

        chartTransition.select<SVGGElement>(".x-axis")
            .duration(duration)
            .call(d3.axisBottom(this.chartElements.xScale)
                .tickSize(0)
                .tickPadding(8)
                .tickValues(distanceTicks.map(d => d * kmToDistance))
                .tickFormat((_d, i) => distanceTicks[i].toString())
            );

        const mToHeight = units === "imperial" ? 3.28084 : 1;
        const heightScale = d3.scaleLinear()
            .domain(this.chartElements.yScale.domain().map(d => d * mToHeight));
        const heightTicks = heightScale.ticks(5);

        chartTransition.select<SVGGElement>(".y-axis")
            .duration(duration)
            .call(d3.axisLeft(this.chartElements.yScale)
                .tickSizeInner(-this.chartElements.width)
                .tickSizeOuter(0)
                .tickPadding(8)
                .tickValues(heightTicks.map(d => d / mToHeight))
                .tickFormat((_d, i) => heightTicks[i].toString())
            );
        let slopeData = [] as [number, number][];
        if (data.length > 0) {
            const slopePoints = this.resampleToChartResolution(this.statistics.points,
                p => p.coordinate[0], p => p.slope, this.chartElements.xScaleOriginal.domain());
            slopeData = regressionLoess<RouteStatisticsPoint>()
                .x(d => d.coordinate[0])
                .y(d => d.slope)
                .bandwidth(0.03)(slopePoints);
        }
        if (slopeData.length > 1) {
            const xMin = slopeData[0][0];
            const xMax = slopeData[slopeData.length - 1][0];
            this.chartElements.slopeLinearGradient.selectAll("stop").remove();
            this.chartElements.slopeLinearGradient
                .attr("x1", this.chartElements.xScale(xMin))
                .attr("x2", this.chartElements.xScale(xMax));

            for (const slopePoint of slopeData) {
                const offset = (slopePoint[0] - xMin) / (xMax - xMin);
                this.chartElements.slopeLinearGradient.append("stop")
                    .attr("offset", `${offset * 100}%`)
                    .attr("stop-color", this.routeSlopeToColor(slopePoint[1]))
                    .attr("stop-opacity", 0.6);
            }

            // Area generator: top edge follows elevation, bottom is chart floor
            const area = d3.area<[number, number]>()
                .curve(d3.curveCatmullRom)
                .x(d => this.chartElements.xScale(d[0]))
                .y0(this.chartElements.height)
                .y1(d => this.chartElements.yScale(d[1]));

            this.chartElements.chartArea.select(".slope-area")
                .attr("fill", "url(#slope-gradient)")
                .attr("d", area(visibleData));
        }
    }

    /**
     * Reduces the points to what the chart can actually draw: the lowest and the highest of every
     * pixel of the given range, so that peaks are kept and the rest is dropped before it reaches d3.
     * Zooming in runs this again on the smaller range, so no detail is lost - it is only left undrawn
     * while there are no pixels to draw it on.
     */
    private resampleToChartResolution<TPoint>(points: readonly TPoint[],
        getX: (point: TPoint) => number,
        getY: (point: TPoint) => number,
        [rangeStart, rangeEnd]: number[]): TPoint[] {
        const pixels = Math.max(Math.round(this.chartElements.width), 1);
        const pixelSize = (rangeEnd - rangeStart) / pixels;
        if (!(pixelSize > 0) || points.length <= 2 * pixels) {
            return points as TPoint[];
        }
        const resampled = [] as TPoint[];
        let currentPixel: number = null;
        let lowestIndex = -1;
        let highestIndex = -1;
        let lastIndexBeforeRange = -1;
        let firstIndexAfterRange = -1;
        // The points are ordered by their distance along the route, which is what getX returns
        for (let index = 0; index < points.length; index++) {
            const x = getX(points[index]);
            if (x < rangeStart) {
                lastIndexBeforeRange = index;
                continue;
            }
            if (x > rangeEnd) {
                firstIndexAfterRange = index;
                break;
            }
            const pixel = Math.floor((x - rangeStart) / pixelSize);
            if (pixel !== currentPixel) {
                this.addPixelExtremes(resampled, points, lowestIndex, highestIndex);
                currentPixel = pixel;
                lowestIndex = -1;
                highestIndex = -1;
            }
            if (lowestIndex < 0 || getY(points[index]) < getY(points[lowestIndex])) {
                lowestIndex = index;
            }
            if (highestIndex < 0 || getY(points[index]) > getY(points[highestIndex])) {
                highestIndex = index;
            }
        }
        this.addPixelExtremes(resampled, points, lowestIndex, highestIndex);
        // The points just outside the range keep the line going all the way to its edges
        if (lastIndexBeforeRange >= 0) {
            resampled.unshift(points[lastIndexBeforeRange]);
        }
        if (firstIndexAfterRange >= 0) {
            resampled.push(points[firstIndexAfterRange]);
        }
        return resampled;
    }

    /**
     * Adds the lowest and the highest point of a pixel to the resampled points, in the order they
     * appear in the route, so that the line does not zigzag inside the pixel.
     * Does nothing when the pixel has no points, which is the case before the first one is found.
     */
    private addPixelExtremes<TPoint>(resampled: TPoint[], points: readonly TPoint[], lowestIndex: number, highestIndex: number) {
        if (lowestIndex < 0) {
            return;
        }
        resampled.push(points[Math.min(lowestIndex, highestIndex)]);
        if (lowestIndex !== highestIndex) {
            resampled.push(points[Math.max(lowestIndex, highestIndex)]);
        }
    }

    public toggleKmMarker() {
        this.store.dispatch(new ToggleIsShowKmMarkersAction());
    }

    public toggleSlope() {
        this.store.dispatch(new ToggleIsShowSlopeAction());
    }

    private updateKmMarkers(route = this.getRouteForChart()) {
        this.kmMarkersSource.set({
            type: "FeatureCollection",
            features: []
        });
        if (route == null) {
            return;
        }
        if (this.isKmMarkersOn() === false) {
            return;
        }
        if (route.latlngs.length <= 0) {
            return;
        }

        const points = this.getDistancePoints(route.latlngs);
        const features = [] as GeoJSON.Feature<GeoJSON.Point>[];
        for (let i = 0; i < points.length; i++) {
            features.push({
                type: "Feature",
                properties: { label: (i * this.getMarkerDistance()).toString() },
                geometry: {
                    type: "Point",
                    coordinates: [points[i].lng, points[i].lat]
                }
            });
        }
        this.kmMarkersSource.set({
            type: "FeatureCollection",
            features
        });
    }

    private getDistancePoints(latlngs: Immutable<LatLngAltTime[]>): LatLngAltTime[] {
        let length = 0;
        const units = this.store.selectSnapshot((state: ApplicationState) => state.configuration.units);
        const markersDistance = this.getMarkerDistance() * (units === "metric" ? 1000 : 1609.34);
        const start = latlngs[0];
        const results = [start];
        let previousPoint = start;
        for (const latlng of latlngs) {
            const currentDistance = SpatialHelper.getDistanceInMeters(previousPoint, latlng);
            length += currentDistance;
            if (length < markersDistance) {
                previousPoint = latlng;
                continue;
            }
            let markersToAdd = -1;
            while (length > markersDistance) {
                length -= markersDistance;
                markersToAdd++;
            }
            const ratio = (currentDistance - length - markersDistance * markersToAdd) / currentDistance;
            results.push(SpatialHelper.getLatlngInterpolatedValue(previousPoint, latlng, ratio));
            for (let i = 1; i <= markersToAdd; i++) {
                const currentRatio = (i * markersDistance) / currentDistance + ratio;
                results.push(SpatialHelper.getLatlngInterpolatedValue(previousPoint, latlng, currentRatio));
            }
            previousPoint = latlng;
        }
        return results;
    }

    private getMarkerDistance(): number {
        if (this.zoom < 7) {
            return 100;
        }
        if (this.zoom < 9) {
            return 50;
        }
        if (this.zoom < 11) {
            return 10;
        }
        if (this.zoom < 13) {
            return 5;
        }
        return 1;
    }

    public toggleExpand() {
        this.isExpanded.set(!this.isExpanded());
        this.redrawChart();
    }

    private updateSubRouteSelectionOnChart() {
        if (this.subRouteRange() == null) {
            this.clearSubRouteSelection();
            return;
        }
        const xStart = this.chartElements.xScale(Math.min(this.subRouteRange().xStart, this.subRouteRange().xEnd));
        const xEnd = this.chartElements.xScale(Math.max(this.subRouteRange().xStart, this.subRouteRange().xEnd));
        this.chartElements.dragSelectionRect.style("display", null)
            .attr("width", xEnd - xStart)
            .attr("x", xStart);

        const start = this.routeStatisticsService.interpolateStatistics(this.statistics, this.chartElements.xScale.invert(xStart));
        const end = this.routeStatisticsService.interpolateStatistics(this.statistics, this.chartElements.xScale.invert(xEnd));
        const latlngs = this.getRouteForChart() ? this.getRouteForChart().latlngs : [];
        const statistics = this.routeStatisticsService.getStatisticsByRange(latlngs, start, end);
        this.setViewStatisticsValues(statistics);
    }

    public clearSubRouteSelection() {
        this.chartElements.dragSelectionRect.style("display", "none");
        this.subRouteRange.set(null);
        this.setViewStatisticsValues(this.statistics);
    }

    private readonly onSelectedRouteHover = (latlng: LatLngAltTime) => {
        if (!this.isOpen()) {
            return;
        }
        const point = this.getPointFromLatLng(latlng, null);
        this.showChartHover(point);
    };

    private onGeolocationChanged(position: GeolocationPosition) {
        if (position == null) {
            this.currentSpeed.set(null);
            this.heading = null;
            return;
        }
        this.currentSpeed.set(position.coords.speed * 3.6);
        this.heading = position.coords.heading;
        this.cancelableTimeoutService.setTimeoutByName(() => {
            // if there are no location updates reset speed.
            this.currentSpeed.set(null);
            this.heading = null;
        }, 5000, "currentSpeedTimeout");
        this.onRouteDataChanged();
    }

    private refreshLocationGroup() {
        const currentPosition = this.store.selectSnapshot((s: ApplicationState) => s.gpsState).currentPosition;
        const currentLocation = GeoLocationService.positionToLatLngTime(currentPosition);
        const point = this.getPointFromLatLng(currentLocation, this.heading);
        if (!point) {
            this.hideLocationGroup();
            return;
        }
        const chartXCoordinate = this.chartElements.xScale(point.coordinate[0]);
        const chartYCoordinate = this.chartElements.yScale(point.coordinate[1]);
        if (isNaN(chartXCoordinate) || isNaN(chartXCoordinate)) {
            // this is the case of no data on chart
            this.hideLocationGroup();
            return;
        }
        this.chartElements.locationGroup.style("display", null);
        this.chartElements.locationGroup.attr("transform", `translate(${chartXCoordinate}, 0)`);
        this.chartElements.locationGroup.selectAll("circle").attr("cy", chartYCoordinate);
    }

    private hideLocationGroup() {
        if (this.chartElements.locationGroup) {
            this.chartElements.locationGroup.style("display", "none");
        }
    }

    private getPointFromLatLng(latlng: LatLngAltTime, heading: number): RouteStatisticsPoint {
        if (latlng == null) {
            return null;
        }
        if (this.statistics == null) {
            return null;
        }
        const x = this.routeStatisticsService.findDistanceForLatLngInKM(this.statistics, latlng, heading);
        if (x <= 0) {
            return null;
        }
        return this.routeStatisticsService.interpolateStatistics(this.statistics, x);
    }

    private updateStatistics(route = this.getRouteForChart()) {
        if (!route) {
            this.statistics = null;
            this.setViewStatisticsValues(null);
            return;
        }
        const currentPosition = this.store.selectSnapshot((s: ApplicationState) => s.gpsState).currentPosition;
        const currentLocation = GeoLocationService.positionToLatLngTime(currentPosition);
        const closestRouteToGps = route.isClosestToGps ? route.routeData : null;

        const recordedRouteState = this.store.selectSnapshot((s: ApplicationState) => s.recordedRouteState);
        if (recordedRouteState.isRecording && closestRouteToGps) {
            this.statistics = this.routeStatisticsService.getStatisticsForRecordedRouteWithPlannedRoute(
                recordedRouteState.route.latlngs,
                closestRouteToGps,
                currentLocation,
                this.heading);
        } else if (closestRouteToGps) {
            this.statistics = this.routeStatisticsService.getStatisticsForRouteWithLocation(
                closestRouteToGps,
                currentLocation,
                this.heading);
        } else if (route.routeData != null) {
            this.statistics = this.routeStatisticsService.getStatisticsForRoute(route.routeData);
        } else {
            this.statistics = this.routeStatisticsService.getStatisticsForStandAloneRoute(route.latlngs);
        }

        this.routeColor = closestRouteToGps ? closestRouteToGps.color : route.color;
        this.updateIsFollowing();
        this.setViewStatisticsValues(this.statistics);
    }

    /**
     * @returns the route the chart shows, routeData is set when it originates from a route in the state,
     * which allows getting its statistics from the cache instead of calculating them again.
     * This goes over the points of all the routes, call it once and pass the result on.
     */
    private getRouteForChart(): RouteForChart | null {
        const currentPosition = this.store.selectSnapshot((s: ApplicationState) => s.gpsState).currentPosition;
        const currentLocation = GeoLocationService.positionToLatLngTime(currentPosition);
        const closestRouteToGps = this.selectedRouteService.getClosestRouteToGPS(currentLocation, this.heading);
        if (closestRouteToGps) {
            return {
                routeData: closestRouteToGps,
                isClosestToGps: true,
                latlngs: this.selectedRouteService.getLatlngs(closestRouteToGps),
                color: closestRouteToGps.color,
                weight: closestRouteToGps.weight
            };
        }
        const recordedRouteState = this.store.selectSnapshot((s: ApplicationState) => s.recordedRouteState);
        if (recordedRouteState.isRecording) {
            return {
                latlngs: recordedRouteState.route.latlngs,
                color: this.resources.recordedRouteColor,
                weight: 6
            };
        }
        const selectedRoute = this.selectedRouteService.getSelectedRoute();
        if (selectedRoute) {
            return {
                routeData: selectedRoute,
                latlngs: this.selectedRouteService.getLatlngs(selectedRoute),
                color: selectedRoute.color,
                weight: selectedRoute.weight
            };
        }
        return null;
    }

    private getDataFromStatistics(): [number, number][] {
        let data = [] as [number, number][];
        if (this.statistics) {
            data = this.statistics.points.map(p => p.coordinate);
        }
        return data;
    }

    private updateIsFollowing() {
        const newIsFollowing = this.statistics.remainingDistance != null;
        if (this.isFollowing() === newIsFollowing) {
            return;
        }
        this.isFollowing.set(newIsFollowing);
    }

    private updateSlopeRoute(route = this.getRouteForChart()) {
        this.slopeRouteSource.set({
            type: "FeatureCollection",
            features: []
        });
        this.slopeRoutePaint.set({});
        if (!this.isSlopeOn() ||
            route == null ||
            route.latlngs.length === 0 ||
            this.statistics == null ||
            this.statistics.points.length < 2) {
            return;
        }

        this.slopeRouteSource.set({
            type: "FeatureCollection",
            features: [{
                type: "Feature",
                properties: {},
                geometry: {
                    type: "LineString",
                    coordinates: this.statistics.points.map(p => SpatialHelper.toCoordinate(p.latlng))
                }
            }]
        });

        const stops = [0, this.routeSlopeToColor(this.statistics.points[0].slope)];
        for (let pointIndex = 1; pointIndex < this.statistics.points.length; pointIndex++) {
            stops.push(this.statistics.points[pointIndex].coordinate[0] * 1000 / this.statistics.length);
            stops.push(this.routeSlopeToColor(this.statistics.points[pointIndex].slope));
        }
        this.slopeRoutePaint.set({
            "line-width": route.weight,
            "line-gradient": [
                "interpolate",
                ["linear"],
                ["line-progress"],
                ...stops
            ]
        });
    }

    private routeSlopeToColor(slope: number): string {
        let r: number;
        let g: number;
        let b: number;
        if (slope > RouteStatisticsComponent.MAX_SLOPE) {
            slope = RouteStatisticsComponent.MAX_SLOPE;
        } else if (slope < -RouteStatisticsComponent.MAX_SLOPE) {
            slope = -RouteStatisticsComponent.MAX_SLOPE;
        }
        if (slope > 5) {
            // red to yellow
            const ratio = (slope - 5) / (RouteStatisticsComponent.MAX_SLOPE - 5);
            r = 255;
            g = Math.floor(255 * (1 - ratio));
            b = 0;
        }
        else if (slope > 0) {
            // yellow to green
            const ratio = slope / 5;
            r = Math.floor(255 * ratio);
            g = 255;
            b = 0;
        } else {
            // green to blue
            const ratio = slope / -RouteStatisticsComponent.MAX_SLOPE;
            r = 0;
            g = Math.floor(255 * (1 - ratio));
            b = Math.floor(255 * ratio);
        }

        return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
    }

    private getMouseOrTouchChartXPosition(e: Event): number {
        return this.chartElements.xScale.invert(d3.pointers(e)[0][0]);
    }

    private isTouchEvent(e: Event): e is TouchEvent {
        return e.type.startsWith("touch");
    }

    private getDistanceUnitText(): string {
        const units = this.store.selectSnapshot((state: ApplicationState) => state.configuration.units);
        return this.resources.getLongDistanceUnitString(units);
    }

    private getElevationUnitText(): string {
        const units = this.store.selectSnapshot((state: ApplicationState) => state.configuration.units);
        return this.resources.getShortDistanceUnitString(units);
    }

    public getSpeedString(speed: number | null): string {
        if (speed == null) {
            return "";
        }
        const units = this.configurationUnits();
        const factor = units === "metric" ? 1 : 1.60934;
        const speedInUnits = speed / factor;
        if (speedInUnits > 100) {
            return speedInUnits.toFixed(0);
        }
        if (speedInUnits > 10) {
            return speedInUnits.toFixed(1);
        }
        return speedInUnits.toFixed(2);
    }
}
