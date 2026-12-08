import { Component, HostListener, ViewEncapsulation, ElementRef, booleanAttribute, inject, input, output, viewChild, viewChildren, signal, computed, DOCUMENT } from "@angular/core";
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

import { PoiRowComponent } from "../poi-row.component";
import { ResourcesService } from "../../../services/resources.service";
import { ToastService } from "../../../services/toast.service";
import { SearchResultsProvider } from "../../../services/search-results.provider";
import { SpatialHelper } from "../../../services/spatial.helper";
import { isTypingInTextField, isCtrlOrMeta, SHORTCUT_ANALYTICS_CATEGORY } from "../../../services/keyboard-shortcuts";
import { AnalyticsService } from "../../../services/analytics.service";
import { AddRecentSearchResultAction } from "../../../reducers/user.reducer";
import type { ApplicationState, SearchResultsPointOfInterest } from "../../../models";

@Component({
    selector: "search",
    templateUrl: "./search.component.html",
    styleUrls: ["./search.component.scss"],
    encapsulation: ViewEncapsulation.None,
    imports: [NgClass, Dir, MatFormField, MatPrefix, MatSuffix, MatInput, FormsModule, MatAutocompleteTrigger, MatAutocomplete,
        MatAutocompleteOrigin, ReactiveFormsModule, MatOption, MatOptgroup, MatIconButton, PoiRowComponent]
})
export class SearchComponent {

    /** Ranks the places around the map center first and shows how far each one is from it */
    public readonly useMapCenter = input(false, { transform: booleanAttribute });
    public readonly showRecentResults = input(false, { transform: booleanAttribute });
    public readonly placeholder = input.required<string>();

    /** What is done with the picked place is up to the screen, such as opening it or moving its list there */
    public readonly resultSelected = output<SearchResultsPointOfInterest>();

    public readonly searchResults = signal<SearchResultsPointOfInterest[]>([]);

    /** Thumbnails start loading only for these, once typing stopped, see {@link PoiRowComponent.loadThumbnail} */
    public readonly areFullTermResults = signal(false);

    public readonly searchTerm = signal("");

    /** The text in the input as it is typed, ahead of the debounced {@link searchTerm} */
    public readonly typedText = signal("");

    /** The term the {@link searchResults} were found for, so the suggestions are not swapped for results not yet found */
    private readonly searchResultsTerm = signal("");

    /**
     * Until a term is long enough to search and its results arrived, the recent places are offered
     * instead of results, so there is no empty gap while the first search of a term is on its way.
     */
    public readonly isShowingSuggestions = computed(() => this.isTooShortToSearch(this.typedText()) ||
        this.isTooShortToSearch(this.searchResultsTerm()));

    private selectedSearchResults: SearchResultsPointOfInterest = null;
    public readonly searchFrom = new FormControl<string | SearchResultsPointOfInterest>("");

    private selectFirstSearchResults = false;

    public readonly searchFromInput = viewChild<ElementRef>("searchFromInput");
    public readonly matAutocompleteTriggers = viewChildren(MatAutocompleteTrigger);

    public readonly resources = inject(ResourcesService);
    private readonly searchResultsProvider = inject(SearchResultsProvider);
    private readonly toastService = inject(ToastService);
    private readonly store = inject(Store);
    private readonly document = inject(DOCUMENT);
    private readonly analyticsService = inject(AnalyticsService);

    private readonly storedRecentResults = this.store.selectSignal((s: ApplicationState) => s.userState.recentSearchResults);
    public readonly recentResults = computed(() => this.showRecentResults() ? this.storedRecentResults() : []);

    constructor() {
        this.configureInputFormControl(this.searchFrom);
    }

    private configureInputFormControl(input: FormControl<string | SearchResultsPointOfInterest>) {
        const stringValues$ = input.valueChanges.pipe(
            tap(x => {
                if (typeof x !== "string") {
                    this.selectResults(x);
                } else {
                    this.typedText.set(x);
                    if (this.isTooShortToSearch(x)) {
                        this.searchResults.set([]);
                        this.searchResultsTerm.set("");
                    }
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

    /**
     * Empties the input and offers the recent places again. The button keeps the focus in the input,
     * so the keyboard stays up for the next term.
     */
    public clear() {
        this.searchFrom.setValue("");
        this.matAutocompleteTriggers()[0]?.openPanel();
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

    private isTooShortToSearch(term: string): boolean {
        return term.trim().length < SearchResultsProvider.MIN_SEARCH_TERM_LENGTH;
    }

    public async search(isPrefix: boolean) {
        try {
            const term = this.searchTerm();
            const results = await this.searchResultsProvider.getResults(term, isPrefix, this.useMapCenter());
            if (results == null) {
                // A stale response, a newer search superseded it - keep the currently displayed results
                return;
            }
            this.searchResults.set(results);
            this.searchResultsTerm.set(term);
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

    /** How far a result is from the map center the search is biased to, or null when the search does not use it */
    public getDistanceFromMapCenter(result: SearchResultsPointOfInterest): number | null {
        if (!this.useMapCenter() || result.location == null) {
            return null;
        }
        const location = this.store.selectSnapshot((s: ApplicationState) => s.locationState);
        return SpatialHelper.getDistanceInMeters({ lat: location.latitude, lng: location.longitude }, result.location);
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
        this.resultSelected.emit(searchResult);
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
        if (this.isTooShortToSearch(this.typedText())) {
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
}
