import type { ShareUrl, PublicRoutesFilter, Theme, DownloadedArea, SearchResultsPointOfInterest } from "..";

/**
 * this state should be clean every time the app starts
 */
export type InMemoryState = {
    /**
     * The theme that is actually applied - the configured theme with "auto" already resolved to light or dark.
     */
    effectiveTheme: Theme;
    /**
     * What is downloaded for offline usage, keyed by the id of the area. It is read from the device, the files, the
     * files the areas are kept in and the routing plugin, so it is never out of sync with it, and empty until it was
     * read, which is also what an empty device looks like.
     */
    downloadedAreas: Record<string, DownloadedArea>;
    distance: boolean;
    /**
     * Whether following the GPS position is put on hold because the map was moved away from it, until the user
     * is idle or centers the map again.
     */
    isFollowingPaused: boolean;
    following: boolean;
    baseLayer: string;
    fileUrl: string;
    shareUrl: ShareUrl;
    currentUrl: string;
    publicRoutesFilter: PublicRoutesFilter;
    /**
     * The search result picked on the public routes screen, which the screen selects once its map holds
     * it as a route, and marks on the map for as long as it does not.
     */
    publicRoutesSearchResult: SearchResultsPointOfInterest;
    /**
     * The place the list of the places nearby points at, which the map marks on top of its own marker even when that
     * marker is clustered, so picking a place in the list leaves the map and the list where they are.
     */
    highlightedPoi: SearchResultsPointOfInterest;
};
