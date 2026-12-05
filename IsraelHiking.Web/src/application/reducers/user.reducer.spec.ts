import { describe, beforeEach, it, expect } from "vitest";
import { TestBed, inject } from "@angular/core/testing";
import { provideStore, Store } from "@ngxs/store";

import { AddRecentSearchResultAction, UserInfoReducer } from "./user.reducer";
import type { ApplicationState, SearchResultsPointOfInterest } from "../models";

describe("UserInfoReducer", () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [provideStore([UserInfoReducer])]
        });
    });

    it("Should put the latest picked search result first", inject([Store], (store: Store) => {
        store.dispatch(new AddRecentSearchResultAction(createSearchResult("OSM", "1")));
        store.dispatch(new AddRecentSearchResultAction(createSearchResult("OSM", "2")));

        expect(getRecentSearchResultIds(store)).toEqual(["2", "1"]);
    }));

    it("Should move a search result that is picked again to the top instead of listing it twice", inject([Store], (store: Store) => {
        store.dispatch(new AddRecentSearchResultAction(createSearchResult("OSM", "1")));
        store.dispatch(new AddRecentSearchResultAction(createSearchResult("OSM", "2")));
        store.dispatch(new AddRecentSearchResultAction(createSearchResult("OSM", "1")));

        expect(getRecentSearchResultIds(store)).toEqual(["1", "2"]);
    }));

    it("Should keep two search results with the same id from different sources", inject([Store], (store: Store) => {
        store.dispatch(new AddRecentSearchResultAction(createSearchResult("OSM", "1")));
        store.dispatch(new AddRecentSearchResultAction(createSearchResult("Coordinates", "1")));

        expect(getRecentSearchResultIds(store)).toEqual(["1", "1"]);
    }));

    it("Should keep only the latest five search results", inject([Store], (store: Store) => {
        for (const id of ["1", "2", "3", "4", "5", "6", "7"]) {
            store.dispatch(new AddRecentSearchResultAction(createSearchResult("OSM", id)));
        }

        expect(getRecentSearchResultIds(store)).toEqual(["7", "6", "5", "4", "3"]);
    }));
});

function createSearchResult(source: string, id: string): SearchResultsPointOfInterest {
    return { source, id } as SearchResultsPointOfInterest;
}

function getRecentSearchResultIds(store: Store): string[] {
    return store.selectSnapshot((s: ApplicationState) => s.userState.recentSearchResults).map(r => r.id);
}
