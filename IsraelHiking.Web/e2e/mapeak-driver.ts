import { expect } from "vitest";

import { LOCATION, type AppElement, type AppHelper } from "./app-helper";

/**
 * What a user does in mapeak, for the end to end tests to be written in. It knows the app and not the platform: how an
 * element is clicked or an image is picked is up to the helper of the platform the tests run on.
 */
export class MapeakDriver {
    public readonly platform: string;
    public readonly canPickImages: boolean;
    public readonly canTakePhotos: boolean;
    public readonly canExportFiles: boolean;
    public readonly canCloseApp: boolean;

    constructor(private readonly helper: AppHelper) {
        this.platform = helper.platform;
        this.canPickImages = helper.pickImageFromGallery != null;
        this.canTakePhotos = helper.takePhoto != null;
        this.canExportFiles = helper.expectSavedFile != null;
        this.canCloseApp = helper.closeApp != null;
    }

    /**
     * Opens a clean app and goes through what a new user is shown first - the introduction in the apps and the
     * privacy notice on the web - up to the map at {@link LOCATION}. Reaching the web view of a fresh app can take a new
     * Appium session on iOS, which on the runners of the CI takes minutes.
     */
    public async start() {
        await this.helper.launch();
        const next = this.button("Next");
        const ok = this.button("OK");
        await expect.poll(async () => await next.exists() || await ok.exists(), { timeout: 120000 }).toBe(true);
        if (await ok.exists()) {
            await ok.click();
        } else {
            await this.pageThroughIntroduction();
        }
        await this.button("Edit Point").waitForDisplayed();
        await this.declineUpdate();
        await this.waitForMapAtLocation();
    }

    /**
     * Connects to the browser or the device. Starting a simulator and building and launching WebDriverAgent take up to
     * a quarter of an hour on the runners of the CI.
     */
    public async connect() {
        await this.helper.connect();
    }

    public async stop() {
        await this.helper.stop();
    }

    public async saveFailure(name: string) {
        await this.helper.saveFailure(name.replace(/[^a-z0-9]+/gi, "-"));
    }

    public async addPoint(title: string) {
        await this.button("Edit Point").click();
        await this.helper.clickOnMap(0.7, 0.4);
        await this.input("Title").fill(title);
        await this.button("Save").click();
        await this.input("Title").waitForGone();
    }

    public async openPoint(title: string) {
        await this.pointOnMap(title).click();
        await this.input("Description").waitForDisplayed();
    }

    /** Deletes the point that is open, expects it to be gone from the map and leaves the editing of points. */
    public async deletePoint(title: string) {
        await this.button("Delete Point").click();
        await this.pointOnMap(title).waitForGone();
        await this.button("Edit Point").click();
    }

    /** The image has to make it through the resize, EXIF included, which only runs for a jpeg with EXIF data. */
    public async addImageFromGallery() {
        await this.chooseImageSource("Gallery");
        await this.helper.pickImageFromGallery();
        await this.waitForImageInPoint();
    }

    public async addImageFromCamera() {
        await this.chooseImageSource("Camera");
        await this.helper.takePhoto();
        await this.waitForImageInPoint();
    }

    /** Saves the point that is open and expects its image, with the title as its alternative text, when it is opened again. */
    public async savePointWithImage(title: string) {
        await this.button("Save").click();
        await this.input("Description").waitForGone();
        await this.openPoint(title);
        await this.element(`//*[@mat-dialog-content]//img[@alt="${title}"]`).waitForDisplayed();
    }

    /** The route depends on the production routing server and on OSM, so nothing is expected of it beyond its length. */
    public async planRoute() {
        await this.button("Edit Route").click();
        await this.helper.clickOnMap(0.6, 0.4);
        await this.helper.clickOnMap(0.65, 0.55);
        const length = this.element("//i[contains(@class, \"icon-arrow-right\")]/following-sibling::span");
        await expect.poll(() => length.text(), { timeout: 30000 }).toMatch(/[1-9]/);
    }

    public async exportRoute(fileName: string) {
        await this.openPrivateRoutes();
        await this.button("More...").click();
        await this.button("Export Route").click();
        await this.helper.expectSavedFile(fileName, () => this.button("GPX version 1.1 (.gpx)").click());
    }

    /** A link that starts the app waits for it to load, which on the slow simulators of the CI takes most of a minute. */
    public async openRouteLink(name: string) {
        await this.helper.openLink(`/route?points=31.7683,35.2137;31.7780,35.2354&name=${name}`);
        await this.button("Edit Point").waitForDisplayed(120000);
    }

    /** Expects a route in the private routes by its name, which is all there is to expect of one from the routing server. */
    public async expectPrivateRoute(name: string) {
        await this.openPrivateRoutes();
        await this.element(`//*[not(*)][normalize-space()="${name}"]`).waitForDisplayed();
    }

    public async closeApp() {
        await this.helper.closeApp();
    }

    /**
     * Goes through the pages of the introduction up to the last one, which has a close button instead of the next
     * one. A click while the dialog is still opening is lost, so next is clicked again for as long as the text of the
     * page stays the same.
     */
    private async pageThroughIntroduction() {
        const page = this.element("//*[@mat-dialog-content]");
        while (!(await this.button("Close").exists())) {
            await this.declineUpdate();
            const text = await page.text();
            await expect.poll(async () => {
                const changed = await page.text() !== text;
                if (!changed) {
                    await this.button("Next").click();
                }
                return changed;
            }, { timeout: 180000, interval: 5000 }).toBe(true);
        }
        await this.button("Close").click();
    }

    /** The build of the CI is older than the one in the store, so the app offers to update and that is declined. */
    private async declineUpdate() {
        if (await this.button("No").exists()) {
            await this.button("No").click();
            await this.button("No").waitForGone();
        }
    }

    /**
     * The map moves to the location once the first one arrives, and editing stops it from following the location, so
     * the tests start only once the address of the map, which follows it, is around the location. The center of the
     * map is north of the location, which the app keeps low on the screen.
     */
    private async waitForMapAtLocation() {
        await expect.poll(async () => {
            const [, latitude, longitude] = /\/map\/[\d.]+\/([\d.]+)\/([\d.]+)/.exec(await this.helper.address()) ?? [];
            return Math.abs(+latitude - LOCATION.latitude) < 0.2 && Math.abs(+longitude - LOCATION.longitude) < 0.01;
        }, { timeout: 60000 }).toBe(true);
    }

    private async chooseImageSource(source: "Camera" | "Gallery") {
        await this.element("//a[@aria-label=\"Camera\"]").click();
        await this.element(`//button[normalize-space()="${source}"]`).click();
    }

    /**
     * Waits for the image in the dialog of the point, which the emulator of the CI takes longer to resize than anything
     * else the tests wait for, and for the app to be in front again.
     */
    private async waitForImageInPoint() {
        await this.element("//*[@mat-dialog-content]//img").waitForDisplayed(120000);
        await this.helper.returnToApp?.();
    }

    private async openPrivateRoutes() {
        if (!(await this.button("Add Route").isDisplayed())) {
            await this.button("Private Routes").click();
        }
        await this.button("Add Route").waitForDisplayed();
    }

    private pointOnMap(title: string) {
        return this.element(`//div[contains(@class, "maplibregl-popup-content")][contains(normalize-space(), "${title}")]`);
    }

    /** A button by its text or, for one that only has an icon, by its aria-label. */
    private button(name: string) {
        return this.element(`//*[self::button or @role="button"][normalize-space()="${name}" or @aria-label="${name}"]`);
    }

    private input(label: string) {
        return this.element(`//mat-form-field[.//mat-label[normalize-space()="${label}"]]//*[self::input or self::textarea]`);
    }

    private element(xpath: string): AppElement {
        return this.helper.element(xpath);
    }
}
