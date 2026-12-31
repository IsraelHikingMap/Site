import type { RouteEditModeType, RoutingType } from "..";

export type RouteEditingState = {
    routingType: RoutingType;
    selectedRouteId: string;
    editMode: RouteEditModeType;
    opacity: number;
    weight: number;
};
