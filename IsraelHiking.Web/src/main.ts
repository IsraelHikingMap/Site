import { enableProdMode, provideZonelessChangeDetection } from "@angular/core";
import { environment } from "./environments/environment";
import {
    bootstrapApplication,
    provideClientHydration,
    withEventReplay,
    withNoHttpTransferCache,
    withNoIncrementalHydration
} from "@angular/platform-browser";
import { provideMaplibreWorker } from "@maplibre/ngx-maplibre-gl/config"
import { appConfig } from "./application/app.config";
import { AppRootComponent } from "./application/components/screens/app-root.component";

/**
 * Keeps the app from getting stuck zoomed in after a rotation, since a user can not pinch back out of it there.
 * The website is left out as limiting the zoom there hurts accessibility.
 */
function disablePageZoom() {
    document.querySelector<HTMLMetaElement>("meta[name=viewport]").content += ", maximum-scale=1.0";
}

if (environment.production) {
    enableProdMode();
}

if (environment.isCapacitor) {
    disablePageZoom();
}

bootstrapApplication(AppRootComponent, {
    ...appConfig,
    providers: [
        provideZonelessChangeDetection(),
        ...appConfig.providers,
        // The http transfer cache is keyed by the absolute url, and prerendering resolves relative
        // urls against its own origin, so its entries can never be matched by the browser. Turning
        // it off drops the unusable copy of the translations from every prerendered page.
        provideClientHydration(withEventReplay(), withNoIncrementalHydration(), withNoHttpTransferCache()),
        provideMaplibreWorker("maplibre-gl-worker.mjs")
    ]
});
