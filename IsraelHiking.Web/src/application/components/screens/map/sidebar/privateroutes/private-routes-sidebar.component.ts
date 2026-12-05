import { Component, inject, computed, signal } from "@angular/core";
import { MatButton, MatIconButton, MatMiniFabButton, MatAnchor } from "@angular/material/button";
import { MatDivider } from "@angular/material/divider";
import { MatBadge } from "@angular/material/badge";
import { MatExpansionPanel, MatExpansionPanelContent } from "@angular/material/expansion";
import { MatTooltip } from "@angular/material/tooltip";
import { NgClass, NgStyle } from "@angular/common";
import { MatDialog } from "@angular/material/dialog";
import { Dir } from "@angular/cdk/bidi";
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from "@angular/cdk/drag-drop";
import { MatFormFieldModule } from "@angular/material/form-field";
import { MatError, MatInput } from "@angular/material/input";
import { MatSlider, MatSliderThumb } from "@angular/material/slider";
import { FormsModule } from "@angular/forms";
import { MatRadioButton, MatRadioGroup } from "@angular/material/radio";
import { MatMenu, MatMenuItem, MatMenuTrigger } from "@angular/material/menu";
import { Store } from "@ngxs/store";
import { Immutable } from "immer";

import { ShareEditDialogComponent, ShareEditDialogComponentData } from "../../../../dialogs/share-edit-dialog.component";
import { FileSaveDialogComponent } from "../../../../dialogs/file-save-dialog.component";
import { DistancePipe } from "../../../../../pipes/distance.pipe";
import { AnalyticsDirective } from "../../../../../directives/analytics.directive";
import { NameInUseValidatorDirective } from "../../../../../directives/name-in-use-validator.directive";
import { SelectedRouteService } from "../../../../../services/selected-route.service";
import { ResourcesService } from "../../../../../services/resources.service";
import { SidebarService } from "../../../../../services/sidebar.service";
import { FileService } from "../../../../../services/file.service";
import { ToastService } from "../../../../../services/toast.service";
import { RouteStatistics, RouteStatisticsService } from "../../../../../services/route-statistics.service";
import { SpatialHelper } from "../../../../../services/spatial.helper";
import { MapService } from "../../../../../services/map.service";
import { LogReaderService } from "../../../../../services/log-reader.service";
import { ShareUrlsService } from "../../../../../services/share-urls.service";
import { DataContainerService } from "../../../../../services/data-container.service";
import { RoutesFactory } from "../../../../../services/routes.factory";
import { ChangeRouteStateAction, ToggleAllRoutesAction, DeleteAllRoutesAction, AddRouteAction, ChangeRoutePropertiesAction, DeleteRouteAction, BulkReplaceRoutesAction } from "../../../../../reducers/routes.reducer";
import { SetOpacityAction, SetSelectedRouteAction, SetWeightAction } from "../../../../../reducers/route-editing.reducer";
import { editableCopy } from "../../../../../reducers/editable-copy";
import type { ApplicationState, LatLngAltTime, RouteData } from "../../../../../models";

@Component({
    selector: "private-routes-sidebar",
    templateUrl: "./private-routes-sidebar.component.html",
    styleUrls: ["./private-routes-sidebar.component.scss"],
    imports: [Dir, MatButton, MatIconButton, MatAnchor, MatDivider, MatBadge, MatExpansionPanel, MatExpansionPanelContent, AnalyticsDirective, MatTooltip, NgClass, NgStyle, MatFormFieldModule, MatInput, FormsModule, MatSlider, MatError, NameInUseValidatorDirective, MatSliderThumb, MatMiniFabButton, MatRadioButton, MatRadioGroup, DistancePipe, MatMenu, MatMenuItem, MatMenuTrigger, CdkDrag, CdkDropList, CdkDragHandle]
})
export class PrivateRoutesSidebarComponent {
    public readonly resources = inject(ResourcesService);

    private readonly store = inject(Store);
    private readonly dialog = inject(MatDialog);
    private readonly routesFactory = inject(RoutesFactory);
    private readonly selectedRouteService = inject(SelectedRouteService);
    private readonly sidebarService = inject(SidebarService);
    private readonly fileService = inject(FileService);
    private readonly toastService = inject(ToastService);
    private readonly routeStatisticsService = inject(RouteStatisticsService);
    private readonly mapService = inject(MapService);
    private readonly logReaderService = inject(LogReaderService);
    private readonly shareUrlsService = inject(ShareUrlsService);
    private readonly dataContainerService = inject(DataContainerService);

    public routes = this.store.selectSignal((state: ApplicationState) => state.routes.present);
    public readonly colors = this.routesFactory.colors;
    /** The route whose properties are open for editing under it - one at a time, like an accordion. */
    public readonly editedRouteId = signal<string>(null);
    public selectedRouteId = this.store.selectSignal((state: ApplicationState) => state.routeEditingState.selectedRouteId);
    public hiddenRoutesCount = this.store.selectSignal((state: ApplicationState) => state.routes.present.filter(route => route.state === "Hidden").length);
    public isAllRoutesHidden = this.store.selectSignal((state: ApplicationState) => state.routes.present.every(route => route.state === "Hidden"));
    private readonly routeStatistics = computed(() => {
        const result: Record<string, RouteStatistics> = {};
        for (const route of this.routes()) {
            result[route.id] = this.routeStatisticsService.getStatisticsForRoute(route);
        }
        return result;
    });

    public close() {
        this.sidebarService.hide();
    }

    public addRoute(event: Event) {
        event.stopPropagation();
        const routeData = this.routesFactory.createRouteData(this.selectedRouteService.createRouteName(),
            this.selectedRouteService.getLeastUsedColor());

        const selectedRoute = this.selectedRouteService.getSelectedRoute();
        routeData.state = selectedRoute != null && selectedRoute.state !== "Hidden" ? selectedRoute.state : "ReadOnly";
        this.store.dispatch(new AddRouteAction(routeData));
        this.selectedRouteService.setSelectedRoute(routeData.id);
    }

    public toggleRouteVisibility(event: Event, routeData: Immutable<RouteData>) {
        event.stopPropagation();
        const selectedRoute = this.selectedRouteService.getSelectedRoute();
        if (selectedRoute != null && routeData.id === selectedRoute.id && routeData.state !== "Hidden") {
            this.store.dispatch(new SetSelectedRouteAction(null));
            this.store.dispatch(new ChangeRouteStateAction(routeData.id, "Hidden"));
            return;
        }
        const newRouteState = selectedRoute != null && selectedRoute.state !== "Hidden" ? selectedRoute.state : "ReadOnly";
        this.store.dispatch(new ChangeRouteStateAction(routeData.id, newRouteState));
        this.selectedRouteService.setSelectedRoute(routeData.id);
    }

    public selectRoute(event: Event, routeData: Immutable<RouteData>) {
        event.stopPropagation();
        const selectedRoute = this.selectedRouteService.getSelectedRoute();
        if (selectedRoute?.id === routeData.id) {
            return;
        }
        const newRouteState = selectedRoute != null && selectedRoute.state !== "Hidden" ? selectedRoute.state : "ReadOnly";
        this.store.dispatch(new ChangeRouteStateAction(routeData.id, newRouteState));
        this.selectedRouteService.setSelectedRoute(routeData.id);
    }

    public toggleAllRoutes(event: Event) {
        event.stopPropagation();
        this.store.dispatch(new ToggleAllRoutesAction());
        if (this.isAllRoutesHidden()) {
            this.store.dispatch(new SetSelectedRouteAction(null));
        }
    }

    public isRouteVisible(routeData: Immutable<RouteData>): boolean {
        return routeData.state !== "Hidden";
    }

    public async openFile(event: Event) {
        const files = this.fileService.getFilesFromEvent(event);
        if (files.length !== 1) {
            return;
        }
        const file = files[0];
        if (file.name.endsWith(".json")) {
            this.toastService.info(this.resources.openingAFilePleaseWait);
            await this.fileService.writeStyle(file.name, await file.text());
            this.toastService.confirm({ type: "Ok", message: this.resources.finishedOpeningTheFile });
            return;
        }
        if (file.name.endsWith(".txt") && file.name.includes("log")) {
            this.toastService.info(this.resources.openingAFilePleaseWait);
            const fileContent = await file.text();
            if (!this.logReaderService.readLogFile(fileContent)) {
                this.toastService.warning(this.resources.unableToLoadFromFile);
            }
            return;
        }
        try {
            await this.fileService.addRoutesFromFile(file);
        } catch (ex) {
            this.toastService.error(ex as Error, this.resources.unableToLoadFromFile);
        }
    }

    public deleteAllRoutes(event: Event) {
        event.stopPropagation();
        this.toastService.confirm({
            message: this.routes().length === 1
                ? this.resources.areYouSureYouWantToDeleteTheRoute
                : this.resources.areYouSureYouWantToDeleteAllRoutes.replace("{{count}}", `${this.routes().length}`),
            type: "YesNo",
            confirmAction: () => {
                this.store.dispatch(new DeleteAllRoutesAction());
            },
            declineAction: () => { }
        });
    }

    public getStatistics(routeData: Immutable<RouteData>): RouteStatistics {
        return this.routeStatistics()[routeData.id];
    }

    public getCheckIconColor(color: string) {
        return this.routesFactory.invertColorToBW(color);
    }

    public updateProperty<TProperty extends keyof RouteData>(routeData: Immutable<RouteData>, property: TProperty, value: RouteData[TProperty]) {
        // a shallow copy is enough here since only the route's properties are read from this object.
        const newRouteData = { ...routeData } as RouteData;
        newRouteData[property] = value;
        if (property === "opacity") {
            this.store.dispatch(new SetOpacityAction(value as number));
        } else if (property === "weight") {
            this.store.dispatch(new SetWeightAction(value as number));
        }
        this.store.dispatch(new ChangeRoutePropertiesAction(routeData.id, newRouteData));
    }

    public async saveRouteToFile(routeData: Immutable<RouteData>) {
        if (routeData.segments.length === 0 && routeData.markers.length === 0) {
            this.toastService.warning(this.resources.unableToSaveAnEmptyRoute);
            return;
        }
        this.dialog.open<FileSaveDialogComponent, RouteData>(FileSaveDialogComponent, {
            data: editableCopy(routeData)
        });
    }

    public moveToRoute(routeData: Immutable<RouteData>) {
        const latLngs = this.getLatlngs(routeData);
        if (latLngs.length === 0) {
            this.toastService.error(new Error("Route data is empty"), this.resources.pleaseAddPointsToRoute);
            return;
        }
        const bounds = SpatialHelper.getBounds(latLngs);
        if (routeData.state === "Hidden") {
            this.toastService.warning(this.resources.routeIsHidden);
        }
        this.mapService.fitBounds(bounds);
    }

    public share() {
        if (this.store.selectSnapshot((s: ApplicationState) => s.userState).userInfo == null) {
            this.toastService.warning(this.resources.loginRequired);
            return;
        }
        const dataContainer = this.dataContainerService.getContainerForRoutes(this.routes().filter(r => r.state !== "Hidden"));
        if (this.dataContainerService.isContainerEmpty(dataContainer)) {
            this.toastService.warning(this.resources.unableToSaveAnEmptyRoute);
            return;
        }
        this.dialog.open<ShareEditDialogComponent, ShareEditDialogComponentData>(ShareEditDialogComponent, {
            width: "480px",
            data: {
                fullShareUrl: editableCopy(this.shareUrlsService.getSelectedShareUrl()),
                dataContainer,
                hasHiddenRoutes: this.routes().some(r => r.state === "Hidden")
            }
        });
    }

    public deleteRoute(event: Event, routeData: Immutable<RouteData>) {
        event.stopPropagation();
        this.toastService.confirm({
            message: this.resources.areYouSure,
            type: "YesNo",
            confirmAction: () => {
                const selectedRoute = this.selectedRouteService.getSelectedRoute();
                if (selectedRoute && selectedRoute.id === routeData.id) {
                    this.store.dispatch(new SetSelectedRouteAction(null));
                }
                this.store.dispatch(new DeleteRouteAction(routeData.id));
            },
            declineAction: () => { }
        });
    }

    public duplicateRoute(routeData: Immutable<RouteData>) {
        const duplicatedRoute = this.routesFactory.createDuplicateRouteData(routeData,
            this.selectedRouteService.createRouteName(routeData.name),
            this.selectedRouteService.getLeastUsedColor(routeData.color));
        duplicatedRoute.state = routeData.state === "Hidden" ? "ReadOnly" : routeData.state;
        this.store.dispatch(new AddRouteAction(duplicatedRoute));
        this.selectedRouteService.setSelectedRoute(duplicatedRoute.id);
    }

    public reverseRoute(routeData: Immutable<RouteData>) {
        this.selectedRouteService.reverseRoute(routeData.id);
        this.toastService.info(this.resources.dataUpdatedSuccessfully);
    }

    private getLatlngs(routeData: Immutable<RouteData>): LatLngAltTime[] {
        let latLngs: LatLngAltTime[] = [];
        for (const segment of routeData.segments) {
            latLngs = latLngs.concat(segment.latlngs);
        }
        for (const markers of routeData.markers) {
            latLngs.push(markers.latlng);
        }
        return latLngs;
    }

    public drop(event: CdkDragDrop<string[]>) {
        const currentRoutes = [...this.store.selectSnapshot((s: ApplicationState) => s.routes).present] as RouteData[];
        moveItemInArray(currentRoutes, event.previousIndex, event.currentIndex);
        this.store.dispatch(new BulkReplaceRoutesAction(currentRoutes));
    }
}
