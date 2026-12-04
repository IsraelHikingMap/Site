import { Component, HostListener, ViewEncapsulation, ElementRef, inject, input, viewChild, viewChildren, signal, computed, DOCUMENT } from "@angular/core";
import { Router } from "@angular/router";
import { NgClass } from "@angular/common";
import { Dir } from "@angular/cdk/bidi";
import { MatFormField, MatPrefix } from "@angular/material/form-field";
import { MatInput } from "@angular/material/input";
import { MatIconButton } from "@angular/material/button";
import { MatOption } from "@angular/material/core";
import { MatAutocompleteTrigger, MatAutocomplete, MatAutocompleteOrigin } from "@angular/material/autocomplete";
import { FormControl, FormsModule, ReactiveFormsModule } from "@angular/forms";
import { debounceTime, filter, tap, distinctUntilChanged, share } from "rxjs/operators";
import { Store } from "@ngxs/store";

import { ResourcesService } from "../services/resources.service";
import { RouteStrings } from "../services/hash.service";
import { ToastService } from "../services/toast.service";
import { SearchResultsProvider } from "../services/search-results.provider";
import { isTypingInTextField, isCtrlOrMeta, SHORTCUT_ANALYTICS_CATEGORY } from "../services/keyboard-shortcuts";
import { AnalyticsService } from "../services/analytics.service";
import { SetPublicRoutesSearchResultAction, SetSearchTermAction } from "../reducers/in-memory.reducer";
import type { ApplicationState, SearchResultsPointOfInterest } from "../models";

@Component({
    selector: "search",
    templateUrl: "./search.component.html",
    styleUrls: ["./search.component.scss"],
    encapsulation: ViewEncapsulation.None,
    imports: [NgClass, Dir, MatFormField, MatPrefix, MatInput, FormsModule, MatAutocompleteTrigger, MatAutocomplete, MatAutocompleteOrigin, ReactiveFormsModule, MatOption, MatIconButton]
})
export class SearchComponent {

    /**
     * Shrinks the place search to an icon on a narrow screen, which leaves room next to it in the toolbar. Tapping
     * the icon focuses the input right away, so reaching the keyboard takes no more taps than the full search did.
     */
    public readonly isCollapsible = input(false);

    public readonly isExpanded = signal(false);

    public readonly isCollapsed = computed(() => this.isCollapsible() && this.isPoisSearch() && !this.isExpanded());

    public readonly searchResults = signal<SearchResultsPointOfInterest[]>([]);
    public readonly searchTerm = signal("");
    private selectedSearchResults: SearchResultsPointOfInterest = null;
    public readonly searchFrom = new FormControl<string | SearchResultsPointOfInterest>("");

    private selectFirstSearchResults = false;

    public readonly searchFromInput = viewChild<ElementRef>("searchFromInput");
    public readonly matAutocompleteTriggers = viewChildren(MatAutocompleteTrigger);

    public readonly resources = inject(ResourcesService);
    private readonly searchResultsProvider = inject(SearchResultsProvider);
    private readonly toastService = inject(ToastService);
    private readonly router = inject(Router);
    private readonly store = inject(Store);
    private readonly document = inject(DOCUMENT);
    private readonly analyticsService = inject(AnalyticsService);

    private readonly currentUrl = this.store.selectSignal((s: ApplicationState) => s.inMemoryState.currentUrl);

    public readonly isPoisSearch = computed(() => {
        const currentUrl = this.currentUrl();
        return currentUrl !== RouteStrings.ROUTE_SHARES && currentUrl !== RouteStrings.ROUTE_TRACES;
    });

    constructor() {
        this.configureInputFormControl(this.searchFrom);
    }

    private configureInputFormControl(input: FormControl<string | SearchResultsPointOfInterest>) {
        const stringValues$ = input.valueChanges.pipe(
            tap(x => {
                if (typeof x !== "string") {
                    this.selectResults(x);
                } else {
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
