import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Each test starts on a clean site, served from the output of build:web-e2e, which uses the production server.
describe("mapeak on the web", () => {
    let browser: Browser;
    let page: Page;

    beforeAll(async () => {
        browser = await chromium.launch();
    });

    afterAll(async () => {
        await browser.close();
    });

    beforeEach(async ({ task, onTestFailed }) => {
        const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
        page = await context.newPage();
        onTestFailed(async () => {
            mkdirSync(RESULTS_DIR, { recursive: true });
            await page.screenshot({ path: join(RESULTS_DIR, `${task.name.replace(/[^a-z0-9]+/gi, "-")}.png`) });
        });
        return () => context.close();
    });

    it("adds a point, opens it and deletes it", async () => {
        await openSite(page, "/map/13.00/31.7734/35.2106");
        await page.getByRole("button", { name: "Edit Point" }).click();
        await clickOnMap(page, 0.7, 0.4);
        await page.getByLabel("Title").fill("My point");
        await page.getByRole("button", { name: "Save" }).click();
        await page.getByLabel("Description").waitFor({ state: "detached" });

        await pointOnMap(page).click();
        await page.getByRole("button", { name: "Delete Point" }).click();
        await pointOnMap(page).waitFor({ state: "detached" });
    });

    // The route depends on the production routing server and on OSM, so nothing is expected of it beyond its length
    it("plans a route and exports it", async () => {
        await openSite(page, "/map/13.00/31.7734/35.2106");
        await page.getByRole("button", { name: "Edit Route" }).click();
        await clickOnMap(page, 0.6, 0.4);
        await clickOnMap(page, 0.65, 0.55);
        await expect.poll(() => page.locator("i.icon-arrow-right + span").first().textContent(), { timeout: 30000 })
            .toMatch(/[1-9]/);

        await page.getByRole("button", { name: "Private Routes" }).click();
        await page.getByRole("button", { name: "More..." }).click();
        await page.getByRole("menuitem", { name: "Export Route" }).click();
        const download = page.waitForEvent("download");
        await page.getByRole("button", { name: "GPX version 1.1 (.gpx)" }).click();
        expect((await download).suggestedFilename()).toBe("Route.gpx");
    });

    // The route of the link depends on the production routing server, so only its name is expected
    it("opens a link to a route", async () => {
        await openSite(page, "/route?points=31.7683,35.2137;31.7780,35.2354&name=Linked-route");
        await page.getByRole("button", { name: "Private Routes" }).click();
        await page.getByText("Linked-route", { exact: true }).waitFor();
    });
});

const RESULTS_DIR = join(import.meta.dirname, "results");

/** Opens the site at the given address and acknowledges the privacy notice a new visitor is shown. */
async function openSite(page: Page, address: string) {
    await page.goto(`http://localhost:4173${address}`);
    await page.getByRole("button", { name: "OK" }).click({ timeout: 60000 });
    await page.getByRole("button", { name: "Edit Point" }).waitFor();
}

/** Clicks on the map at a point given in parts of its width and height. */
async function clickOnMap(page: Page, x: number, y: number) {
    const map = page.locator(".maplibregl-canvas");
    const box = await map.boundingBox();
    await map.click({ position: { x: box.width * x, y: box.height * y } });
}

function pointOnMap(page: Page) {
    return page.locator(".maplibregl-popup-content", { hasText: "My point" });
}
