import { Component, HostListener, ViewEncapsulation, ElementRef, DestroyRef, inject, input, viewChild, viewChildren, signal, computed, afterNextRender, DOCUMENT } from "@angular/core";
import { Router } from "@angular/router";
import { NgClass } from "@angular/common";
import { Dir } from "@angular/cdk/bidi";
import { MatFormField, MatPrefix, MatSuffix } from "@angular/material/form-field";
import { MatInput } from "@angular/material/input";
import { MatIconButton } from "@angular/material/button";
import { MatOptgroup, MatOption } from "@angular/material/core";
import { MatAutocompleteTrigger, MatAutocomplete, MatAutocompleteOrigin } from "@angular/material/autocomplete";
import { FormControl, FormsModule, ReactiveFormsModule } from "@angular/forms";
import { debounceTime, filter, tap, distinctUntilChanged, share } from "rxjs/operators";
import { Store } from "@ngxs/store";

import { DistancePipe } from "../pipes/distance.pipe";
import { ResourcesService } from "../services/resources.service";
import { RouteStrings } from "../services/hash.service";
import { ToastService } from "../services/toast.service";
import { SearchResultsProvider } from "../services/search-results.provider";
import { SpatialHelper } from "../services/spatial.helper";
import { isTypingInTextField, isCtrlOrMeta, SHORTCUT_ANALYTICS_CATEGORY } from "../services/keyboard-shortcuts";
import { AnalyticsService } from "../services/analytics.service";
import { SetPublicRoutesSearchResultAction, SetSearchTermAction } from "../reducers/in-memory.reducer";
import { AddRecentSearchResultAction } from "../reducers/user.reducer";
import type { ApplicationState, SearchResultsPointOfInterest } from "../models";

@Component({
    selector: "search",
    templateUrl: "./search.component.html",
    styleUrls: ["./search.component.scss"],
    encapsulation: ViewEncapsulation.None,
    imports: [NgClass, Dir, MatFormField, MatPrefix, MatSuffix, MatInput, FormsModule, MatAutocompleteTrigger, MatAutocomplete,
        MatAutocompleteOrigin, ReactiveFormsModule, MatOption, MatOptgroup, MatIconButton, DistancePipe]
})
export class SearchComponent {

    /** Three times the size a row shows it at, for a sharp image on a dense screen */
    private static readonly ROW_THUMBNAIL_SIZE = 120;

    /** About twice the size a nearby card shows it at, and one of the sizes Wikimedia keeps ready */
    private static readonly CARD_THUMBNAIL_SIZE = 250;

    /**
     * Shrinks the place search to an icon on a narrow screen, which leaves room next to it in the toolbar. Tapping
     * the icon focuses the input right away, so reaching the keyboard takes no more taps than the full search did.
     */
    public readonly isCollapsible = input(false);

    public readonly isExpanded = signal(false);

    public readonly isCollapsed = computed(() => this.isCollapsible() && this.isPoisSearch() && !this.isExpanded());

    /** The toolbar search while in use, which on a narrow screen covers the map and the menu */
    public readonly isExpandedInToolbar = computed(() => this.isCollapsible() && this.isExpanded());

    public readonly searchResults = signal<SearchResultsPointOfInterest[]>([]);

    /**
     * Thumbnails start loading only for these, once typing stopped, so that typing does not fire a burst of image
     * requests on every keystroke, see {@link loadedThumbnails}.
     */
    public readonly areFullTermResults = signal(false);

    public readonly searchTerm = signal("");

    /** The text in the input as it is typed, ahead of the debounced {@link searchTerm} */
    public readonly typedText = signal("");

    /** Until a term is long enough to search, the recent and the nearby places are offered instead of results */
    public readonly isShowingSuggestions = computed(() => this.typedText().trim().length < SearchResultsProvider.MIN_SEARCH_TERM_LENGTH);

    public readonly nearbyResults = signal<SearchResultsPointOfInterest[]>([]);

    /**
     * The nearby places of the latest focus, so that the images of an earlier one which arrive late are ignored,
     * see {@link showNearbyResultsOnceTheirImagesLoad}.
     */
    private nearbyCandidates: SearchResultsPointOfInterest[] = [];

    /**
     * The thumbnails that arrived. A thumbnail covers its icon only once it is here, so a slow network shows the
     * icon rather than an empty frame, and a result that is still there after the next keystroke keeps its
     * thumbnail although the results of a prefix load none, see {@link areFullTermResults}.
     */
    public readonly loadedThumbnails = signal<ReadonlySet<string>>(new Set());

    private selectedSearchResults: SearchResultsPointOfInterest = null;
    public readonly searchFrom = new FormControl<string | SearchResultsPointOfInterest>("");

    private selectFirstSearchResults = false;

    public readonly searchFromInput = viewChild<ElementRef>("searchFromInput");
    private readonly searchOrigin = viewChild("searchOrigin", { read: ElementRef });
    public readonly matAutocompleteTriggers = viewChildren(MatAutocompleteTrigger);

    public readonly resources = inject(ResourcesService);
    private readonly searchResultsProvider = inject(SearchResultsProvider);
    private readonly toastService = inject(ToastService);
    private readonly router = inject(Router);
    private readonly store = inject(Store);
    private readonly document = inject(DOCUMENT);
    private readonly analyticsService = inject(AnalyticsService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly currentUrl = this.store.selectSignal((s: ApplicationState) => s.inMemoryState.currentUrl);

    public readonly recentResults = this.store.selectSignal((s: ApplicationState) => s.userState.recentSearchResults);

    public readonly isPoisSearch = computed(() => {
        const currentUrl = this.currentUrl();
        return currentUrl !== RouteStrings.ROUTE_SHARES && currentUrl !== RouteStrings.ROUTE_TRACES;
    });

    constructor() {
        this.configureInputFormControl(this.searchFrom);
        afterNextRender(() => this.keepResultsAsWideAsSearch());
    }

    /**
     * The results take the width of the search when they are attached, which a focus does before it widens the
     * search, so they are fitted again whenever its width changes, see {@link fitResultsToSearch}.
     */
    private keepResultsAsWideAsSearch() {
        const observer = new ResizeObserver(() => this.fitResultsToSearch());
        observer.observe(this.searchOrigin().nativeElement);
        this.destroyRef.onDestroy(() => observer.disconnect());
    }

    /**
     * Measures the results again to the width the search has by now, which opening them while they are open does.
     * It is also done when they show, as results that arrive after the search widened show in the width they were
     * attached with.
     */
    public fitResultsToSearch() {
        const trigger = this.matAutocompleteTriggers()[0];
        if (trigger?.panelOpen) {
            trigger.openPanel();
        }
    }

    private configureInputFormControl(input: FormControl<string | SearchResultsPointOfInterest>) {
        const stringValues$ = input.valueChanges.pipe(
            tap(x => {
                if (typeof x !== "string") {
                    this.selectResults(x);
                } else {
                    this.typedText.set(x);
                    this.selectFirstSearchResults = false;
                }
            }),
            filter((x): x is string => typeof x === "string"),
            share()
        );

        // Prefix: fires shortly after each keystroke for fast results
        const terms$ = stringValues$.pipe(
            debounceTime(200),
            distinctUntilChanged(),
            share()
        );

        terms$.subscribe(x => {
            this.searchTerm.set(x);
            this.selectedSearchResults = null;
            this.search(true);
        });

        /*
         * Full term: only fires after typing genuinely stops.
         * It is chained after the prefix stream on purpose - debouncing the raw input again would
         * hide intermediate terms from this stream, so a term that is deleted and retyped quickly
         * (i.e. "abcd" -> "abc" -> "abcd") would look unchanged here and never be searched in full,
         * even though the prefix stream already replaced the results with prefix ones.
         */
        terms$.pipe(
            debounceTime(800)
        ).subscribe(x => {
            this.searchTerm.set(x);
            this.selectedSearchResults = null;
            this.search(false);
        });
    }

    /**
     * Focuses the search input, selecting its text is left to the focus event handler
     */
    public focusOnSearchInput() {
        setTimeout(() => this.searchFromInput()?.nativeElement.focus(), 100);
    }

    /** Focuses the input while still handling the tap, which a mobile browser requires before it shows the keyboard */
    public expand() {
        this.searchFromInput()?.nativeElement.focus();
    }

    /**
     * Leaves the search the way the back button of a screen would, closing its results and the keyboard. The click
     * is kept from the form field, which would focus the input again.
     */
    public collapse(event: Event) {
        event.stopPropagation();
        this.matAutocompleteTriggers()[0]?.closePanel();
        this.searchFromInput()?.nativeElement.blur();
        this.isExpanded.set(false);
    }

    /**
     * Empties the input and offers the recent and nearby places again. The button keeps the focus in the input,
     * so the keyboard stays up for the next term.
     */
    public clear() {
        this.searchFrom.setValue("");
        this.matAutocompleteTriggers()[0]?.openPanel();
    }

    /** Collapses back to the icon once the user is done searching - the input is left and its results are closed */
    public collapseWhenDone() {
        if (this.searchFromInput()?.nativeElement !== this.document.activeElement && !this.matAutocompleteTriggers()[0]?.panelOpen) {
            this.isExpanded.set(false);
        }
    }

    public selectSearchTermOnFocus() {
        const valueOnFocus = this.searchFromInput()?.nativeElement.value;
        setTimeout(() => {
            const input = this.searchFromInput()?.nativeElement;
            // Selecting focuses the input back, and a focused input reopens the results panel -
            // after picking a result the input is blurred on purpose, so leave it alone
            if (input !== this.document.activeElement) {
                return;
            }
            // Selecting lets a new search replace the old term, but only when nothing was typed
            // while waiting - otherwise the next keystroke would replace the character just typed
            if (input.value === valueOnFocus) {
                input.select();
            }
        }, 100);
    }

    public async search(isPrefix: boolean) {
        try {
            const results = await this.searchResultsProvider.getResults(this.searchTerm(), isPrefix, this.shouldUseMapCenter());
            if (results == null) {
                // A stale response, a newer search superseded it - keep the currently displayed results
                return;
            }
            this.searchResults.set(results);
            this.areFullTermResults.set(!isPrefix);
            if (this.selectFirstSearchResults && this.searchResults().length > 0) {
                this.selectResults(this.searchResults()[0]);
            }
            this.selectFirstSearchResults = false;
        } catch {
            this.toastService.warning(this.resources.unableToGetSearchResults);
        }
    }

    public displayResults(results: SearchResultsPointOfInterest) {
        return results ? results.displayName : "";
    }
    /**
     * Return the icon color for the given search result.
     * In case the icon color is black (like in coordinate results, caves, etc.) 
     * return the theme's on-surface color instead.
     * @param result 
     * @returns 
     */
    public getIconColor(result: SearchResultsPointOfInterest): string {
        const color = result.iconColor;
        return color === "black" || color === "#000000" || color === "#000"
            ? "var(--mat-sys-on-surface)"
            : color;
    }

    /**
     * Shows each nearby place only once its image arrived, so a slow network never shows an empty frame, and a
     * place whose image fails is left out. They are appended as they arrive, which keeps the places already shown
     * where they are.
     */
    public showNearbyResultsOnceTheirImagesLoad() {
        const candidates = this.shouldUseMapCenter() ? this.searchResultsProvider.getNearbyResults() : [];
        this.nearbyCandidates = candidates;
        this.nearbyResults.set([]);
        for (const candidate of candidates) {
            const image = new Image();
            image.fetchPriority = "low";
            image.onload = () => {
                if (this.nearbyCandidates === candidates) {
                    this.nearbyResults.update(results => [...results, candidate]);
                }
            };
            image.src = this.getCardThumbnailUrl(candidate);
        }
    }

    public getRowThumbnailUrl(result: SearchResultsPointOfInterest): string | null {
        return this.resources.canResizeImage(result.image) ? this.resources.getResizedImageUrl(result.image, SearchComponent.ROW_THUMBNAIL_SIZE) : null;
    }

    public getCardThumbnailUrl(result: SearchResultsPointOfInterest): string {
        return this.resources.getResizedImageUrl(result.image, SearchComponent.CARD_THUMBNAIL_SIZE);
    }

    public onThumbnailLoad(thumbnailUrl: string) {
        this.loadedThumbnails.update(urls => new Set(urls).add(thumbnailUrl));
    }

    /**
     * Splits the display name, which the server builds as "Title, Container, Country", into the title and the
     * place it is in, to be shown on two lines. Any other display name, such as the typed text of a coordinates
     * result, is the title as a whole.
     */
    public getTitleAndSubtitle(result: SearchResultsPointOfInterest): { title: string, subtitle: string } {
        const titlePrefix = result.title + ", ";
        return result.displayName.startsWith(titlePrefix)
            ? { title: result.title, subtitle: result.displayName.substring(titlePrefix.length) }
            : { title: result.displayName, subtitle: "" };
    }

    /** How far a result is from the map center the search is biased to, or null when no map is shown */
    public getDistanceFromMapCenter(result: SearchResultsPointOfInterest): number | null {
        if (!this.shouldUseMapCenter() || result.location == null) {
            return null;
        }
        const location = this.store.selectSnapshot((s: ApplicationState) => s.locationState);
        return SpatialHelper.getDistanceInMeters({ lat: location.latitude, lng: location.longitude }, result.location);
    }

    public moveToResults(searchResults: SearchResultsPointOfInterest) {
        if (this.router.url.startsWith(RouteStrings.ROUTE_PUBLIC_ROUTES)) {
            this.store.dispatch(new SetPublicRoutesSearchResultAction(searchResults));
            return;
        }

        this.router.navigate([RouteStrings.ROUTE_POI, searchResults.source, searchResults.id]);
    }

    /**
     * Picking a place out of the search results is the earliest deliberate thing most users do with the
     * app, which is why the first action is reported from here, see AnalyticsService.reportFirstAction.
     */
    private selectResults(searchResult: SearchResultsPointOfInterest) {
        this.analyticsService.reportFirstAction();
        this.store.dispatch(new AddRecentSearchResultAction(searchResult));
        this.selectedSearchResults = searchResult;
        // Material focuses the input back right after a result is picked, blurring it once that is
        // done hides the mobile keyboard
        setTimeout(() => this.searchFromInput()?.nativeElement.blur());
        this.moveToResults(searchResult);
    }

    @HostListener("window:keydown", ["$event"])
    public onSearchShortcutKeys(event: KeyboardEvent): void {
        if (isTypingInTextField(event)) {
            return;
        }
        const shortcutName = this.handleSearchShortcut(event);
        if (shortcutName == null) {
            return;
        }
        this.analyticsService.trackEvent(SHORTCUT_ANALYTICS_CATEGORY, shortcutName);
        event.preventDefault();
    }

    private handleSearchShortcut(event: KeyboardEvent): string | null {
        if (event.key === "Enter") {
            return this.handleEnterKeydown();
        }
        if (isCtrlOrMeta(event) && event.code === "KeyF") {
            this.focusOnSearchInput();
            return "Focus search";
        }
        return null;
    }

    /**
     * This function should make sure the ENTER key is behaving as it should:
     * In case there are search results open and non is selected - select the first result.
     * In case a search is being made - when the search is finshed select the first result.
     *
     * @returns the shortcut's name if the key press was handled, null otherwise
     */
    private handleEnterKeydown(): string | null {
        if (this.searchFromInput()?.nativeElement !== this.document.activeElement) {
            return null;
        }
        if (this.isShowingSuggestions()) {
            return null;
        }
        if (this.matAutocompleteTriggers()[0] == null) {
            return null;
        }
        if (this.matAutocompleteTriggers()[0].activeOption != null) {
            return null;
        }
        if (this.selectedSearchResults == null && this.searchResults().length > 0) {
            this.selectResults(this.searchResults()[0]);
            return "Search enter";
        }
        this.selectFirstSearchResults = true;
        return "Search enter";
    }

    /** 
     * Use map center only when the map is visible
     */
    private shouldUseMapCenter(): boolean {
        const currentUrl = this.store.selectSnapshot((s: ApplicationState) => s.inMemoryState.currentUrl);
        return currentUrl !== RouteStrings.ROUTE_ROOT &&
            currentUrl !== RouteStrings.ROUTE_LANDING &&
            currentUrl !== RouteStrings.ROUTE_ABOUT;
    }

    public updateSearchTerm(searchTerm: string) {
        this.store.dispatch(new SetSearchTermAction(searchTerm));
    }

    public placeholder() {
        const currentUrl = this.currentUrl();
        if (currentUrl === RouteStrings.ROUTE_ROOT ||
            currentUrl === RouteStrings.ROUTE_LANDING ||
            currentUrl === RouteStrings.ROUTE_ABOUT) {
            return this.resources.searchLandingPlaceHolder;
        }
        if (currentUrl === RouteStrings.ROUTE_SHARES) {
            return this.resources.searchSavedRoutesPlaceHolder;
        }
        if (currentUrl === RouteStrings.ROUTE_TRACES) {
            return this.resources.searchTracesPlaceHolder;
        }
        return this.resources.searchPlaceHolder;
    }
}
