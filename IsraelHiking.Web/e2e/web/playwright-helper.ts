import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";

import { LOCATION, type AppElement, type AppHelper } from "../app-helper";
import { RESULTS_DIR, WEB_ADDRESS } from "../global-setup";

/** Drives the site, served from the output of build:web-e2e, in Chromium. */
export class PlaywrightHelper implements AppHelper {
    public readonly platform = "web";
    private browser: Browser;
    private page: Page;

    public async connect() {
        this.browser = await chromium.launch();
    }

    public async launch() {
        const context = await this.browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
        this.page = await context.newPage();
        await this.page.goto(`${WEB_ADDRESS}/map/13.00/${LOCATION.latitude}/${LOCATION.longitude}`);
    }

    public async stop() {
        await this.browser?.close();
    }

    public element(xpath: string): AppElement {
        const locator = this.page.locator(`xpath=${xpath}`);
        return {
            click: () => locator.click(),
            fill: text => locator.fill(text),
            text: async () => await locator.textContent() ?? "",
            exists: async () => await locator.count() > 0,
            isDisplayed: () => locator.isVisible(),
            waitForDisplayed: timeout => locator.waitFor({ state: "visible", timeout }),
            waitForGone: () => locator.waitFor({ state: "detached" })
        };
    }

    public async clickOnMap(x: number, y: number) {
        const map = this.page.locator(".maplibregl-canvas");
        const box = await map.boundingBox();
        await map.click({ position: { x: box.width * x, y: box.height * y } });
    }

    public async address() {
        return this.page.url();
    }

    public async openLink(path: string) {
        await this.page.goto(`${WEB_ADDRESS}${path}`);
    }

    public async expectSavedFile(fileName: string, save: () => Promise<void>) {
        const download = this.page.waitForEvent("download");
        await save();
        const suggestedFileName = (await download).suggestedFilename();
        if (suggestedFileName !== fileName) {
            throw new Error(`Expected ${fileName} to be downloaded, got ${suggestedFileName}`);
        }
    }

    public async saveFailure(name: string) {
        mkdirSync(RESULTS_DIR, { recursive: true });
        await this.page?.screenshot({ path: join(RESULTS_DIR, `${name}.png`) });
    }
}
