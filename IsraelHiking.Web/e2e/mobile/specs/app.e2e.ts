import { $, $$, browser } from "@wdio/globals";
import type { ChainablePromiseElement } from "webdriverio";

// The tests run in order on one app, each one starting where the previous one left it.
// What happens inside the app is driven through its web view, the way a browser test would, and only the screens of
// the system - permissions, the photo picker, the camera and the share sheet - are driven through the native driver.
describe("mapeak", () => {
    const isAndroid = process.env.PLATFORM === "android";

    it("starts a clean app and grants the location permission it asks for", async () => {
        await startCleanApp();
    });

    it("adds a point with an image from the gallery and deletes it", async () => {
        await addPoint();
        await openPoint();
        await addImageFromGallery();
        await savePointWithImage();
        await deletePoint();
    });

    // The simulator of iOS has no camera, and the share sheet of iOS is not driven
    if (isAndroid) {
        it("adds a point with an image from the camera and deletes it", async () => {
            await addPoint();
            await openPoint();
            await addImageFromCamera();
            await savePointWithImage();
            await deletePoint();
        });

        it("plans a route and exports it", async () => {
            await planRoute();
            await exportRoute();
        });
    }

    it("opens a link to a route while the app is running", async () => {
        await openRouteLink("Linked-route");
    });

    it("opens a link to a route that starts the app", async () => {
        await browser.execute("mobile: terminateApp", appId());
        await openRouteLink("Cold-linked-route");
    });
});

const POINT_TITLE = "My point";

/**
 * Starts the app with no data and no permissions, at a fixed place. The permissions are left for the app to ask for
 * and granted here, since asking for them is where a wrong R8 configuration takes the app down.
 */
async function startCleanApp() {
    await browser.setGeoLocation({ latitude: 31.7734, longitude: 35.2106, altitude: 0 });
    if (browser.isAndroid) {
        await browser.execute("mobile: clearApp", { appId: "com.mapeak" });
    }
    await browser.execute("mobile: activateApp", appId());
    const allowLocation = browser.isAndroid
        ? $("android=new UiSelector().text(\"While using the app\")")
        : $("-ios predicate string:label == \"Allow While Using App\"");
    await tap(allowLocation, 120000);
    if (browser.isAndroid) {
        // Android asks for the notifications of the background location right after the location itself
        await tap($("android=new UiSelector().text(\"Allow\")"));
    }
    await switchToWebView();
    await button("Next").waitForClickable({ timeout: 60000 });
    await pageThroughIntroduction();
    await click(button("Close"));
    await button("Edit Point").waitForClickable();
    await declineUpdate();
}

/**
 * Goes through the pages of the introduction up to the last one, which has a close button instead of the next one. The
 * page only changes once the app handled the click, so the next click waits for the text of the page to change.
 */
async function pageThroughIntroduction() {
    const page = $("//*[@mat-dialog-content]");
    while (!(await button("Close").isExisting())) {
        await declineUpdate();
        const text = await page.getText();
        await click(button("Next"));
        await browser.waitUntil(async () => await page.getText() !== text);
    }
}

/** The build of the CI is older than the one in the store, so the app offers to update and that offer is declined. */
async function declineUpdate() {
    const no = button("No");
    if (await no.isExisting()) {
        await click(no);
        await no.waitForExist({ reverse: true });
    }
}

async function addPoint() {
    await click(button("Edit Point"));
    await clickOnMap(0.2, -0.1);
    const title = input("Title");
    await title.waitForDisplayed();
    await title.setValue(POINT_TITLE);
    await click(button("Save"));
    await title.waitForExist({ reverse: true });
}

function pointOnMap() {
    return $(`//div[contains(@class, "maplibregl-popup-content")][contains(normalize-space(), "${POINT_TITLE}")]`);
}

async function openPoint() {
    await click(pointOnMap());
    await input("Description").waitForDisplayed();
}

/** Deletes the point that is open, expects it to be gone from the map and leaves the editing of points. */
async function deletePoint() {
    await click(button("Delete Point"));
    await pointOnMap().waitForExist({ reverse: true });
    await click(button("Edit Point"));
}

/** The image in the dialog of a point, which is shown with its title as the alternative text, as it is on the map. */
function imageOfPoint() {
    return $(`//*[@mat-dialog-content]//img[@alt="${POINT_TITLE}"]`);
}

/** The image has to make it through the resize, EXIF included, which only runs for a jpeg with EXIF data. */
async function addImageFromGallery() {
    await chooseImageSource("Gallery");
    await inNativeContext(async () => {
        if (browser.isAndroid) {
            // A tap on the photo while the picker is still opening is lost, and the add button only shows once a
            // photo is selected
            const photo = $("android=new UiSelector().descriptionStartsWith(\"Photo taken on\")");
            const add = $("android=new UiSelector().textStartsWith(\"Add\")");
            await browser.waitUntil(async () => {
                if (!(await add.isDisplayed())) {
                    await tap(photo);
                }
                return await add.waitForDisplayed({ timeout: 5000 }).catch(() => false);
            }, { timeout: 60000 });
            await tap(add);
        } else {
            await tap($("-ios predicate string:type == \"XCUIElementTypeButton\" AND label == \"Allow Full Access\" AND accessible == 1"), 120000);
            await selectAddedPhotoInIosPicker();
        }
    });
    await imageOfPoint().waitForDisplayed();
    await closeLeftoverLoadingScreen();
}

/**
 * The photos of the picker of iOS are drawn by another process and are not in the accessibility tree, so the photo is
 * tapped where it is: a simulator comes with six photos, in a grid of three columns, and the one the tests add is the
 * seventh. The done button is only enabled once a photo is selected, which tells that the tap was not lost.
 */
async function selectAddedPhotoInIosPicker() {
    const done = $("-ios predicate string:type == \"XCUIElementTypeButton\" AND label == \"Done\"");
    await done.waitForDisplayed({ timeout: 120000 });
    const { width } = await browser.getWindowSize();
    const { y: top } = await $$("-ios predicate string:label BEGINSWITH \"Vertical scroll bar\"")[0].getLocation();
    const cell = width / 3;
    await browser.waitUntil(async () => {
        if (!(await done.isEnabled())) {
            await browser.execute("mobile: tap", { x: cell / 2, y: top + cell * 2.5 });
        }
        return await done.waitForEnabled({ timeout: 5000 }).catch(() => false);
    }, { timeout: 60000 });
    await done.click();
}

/** Taking a photo asks for the camera permission, which a wrong R8 configuration crashes on. */
async function addImageFromCamera() {
    await chooseImageSource("Camera");
    await inNativeContext(async () => {
        await tap($("android=new UiSelector().text(\"While using the app\")"));
        await tap($("id=com.android.camera2:id/shutter_button"));
        await tap($("id=com.android.camera2:id/done_button"));
    });
    await imageOfPoint().waitForDisplayed();
    await closeLeftoverLoadingScreen();
}

/**
 * The camera plugin of Android opens its loading screen over the app while it gets an image, and when the image is
 * ready before that screen is, the screen stays open and blocks the app until it is closed with back. The web view
 * goes on being driven behind it, so it is closed here as a user would, before it gets in the way of the next step.
 */
async function closeLeftoverLoadingScreen() {
    if (!browser.isAndroid) {
        return;
    }
    await inNativeContext(async () => {
        await browser.waitUntil(async () => {
            const activity = await browser.getCurrentActivity();
            if (activity.endsWith("LoadingActivity")) {
                await browser.back();
            }
            return activity.endsWith(".MainActivity");
        }, { timeout: 30000, interval: 1000 });
    });
}

async function chooseImageSource(source: "Camera" | "Gallery") {
    await click($("//a[@aria-label=\"Camera\"]"));
    await click($(`//button[normalize-space()="${source}"]`));
}

/** Expects the image in the point, saves the point and expects the image when opening it again. */
async function savePointWithImage() {
    await click(button("Save"));
    await input("Description").waitForExist({ reverse: true });
    await openPoint();
    await imageOfPoint().waitForDisplayed();
}

/** The route depends on the production routing server and on OSM, so nothing is expected of it beyond its length. */
async function planRoute() {
    await click(button("Edit Route"));
    await clickOnMap(0.1, -0.1);
    await clickOnMap(0.15, 0.05);
    const length = $("//i[contains(@class, \"icon-arrow-right\")]/following-sibling::span");
    await browser.waitUntil(async () => /[1-9]/.test(await length.getText()), { timeout: 30000 });
}

async function exportRoute() {
    await openPrivateRoutes();
    await click(button("More..."));
    await click(button("Export Route"));
    await click(button("GPX version 1.1 (.gpx)"));
    await inNativeContext(async () => {
        await $("android=new UiSelector().textContains(\"Route.gpx\")").waitForDisplayed();
        await browser.back();
    });
}

/**
 * The route of the link depends on the production routing server, so only its name is expected, as the text of the
 * route in the list.
 */
async function openRouteLink(name: string) {
    const link = `https://mapeak.com/route?points=31.7683,35.2137;31.7780,35.2354&name=${name}`;
    await browser.switchContext("NATIVE_APP");
    if (browser.isAndroid) {
        await browser.execute("mobile: deepLink", { url: link, package: "com.mapeak" });
    } else {
        // The e2e build is not signed, so mapeak.com links do not open it - the link is shared into the app instead,
        // which reaches it the same way and is then handled as the link itself
        await browser.execute("mobile: deepLink", {
            url: `mapeak://share?sharedText=${encodeURIComponent(link)}`,
            bundleId: "com.mapeak"
        });
    }
    await switchToWebView();
    await openPrivateRoutes();
    await $(`//*[not(*)][normalize-space()="${name}"]`).waitForDisplayed();
}

async function openPrivateRoutes() {
    if (!(await button("Add Route").isDisplayed())) {
        await click(button("Private Routes"));
    }
    await button("Add Route").waitForDisplayed();
}

function appId() {
    return browser.isAndroid ? { appId: "com.mapeak" } : { bundleId: "com.mapeak" };
}

/** A button by its text or, for one that only has an icon, by its aria-label. */
function button(name: string) {
    return $(`//*[self::button or @role="button"][normalize-space()="${name}" or @aria-label="${name}"]`);
}

function input(label: string) {
    return $(`//mat-form-field[.//mat-label[normalize-space()="${label}"]]//*[self::input or self::textarea]`);
}

async function click(element: ChainablePromiseElement, timeout?: number) {
    await element.waitForClickable({ timeout });
    await element.click();
}

/** Taps on an element of a screen of the system, where there is no telling whether it is clickable. */
async function tap(element: ChainablePromiseElement, timeout?: number) {
    await element.waitForDisplayed({ timeout });
    await element.click();
}

/** Clicks on the map at an offset from its center, given in parts of its width and height. */
async function clickOnMap(x: number, y: number) {
    const map = $(".maplibregl-canvas");
    const size = await map.getSize();
    await map.click({ x: Math.round(size.width * x), y: Math.round(size.height * y) });
}

/**
 * Switches to the web view of the app, waiting for it to be there. A web view of an app that was started again is a
 * new one, and on iOS it is named after the new process, so the last one listed is taken.
 */
async function switchToWebView() {
    let webView: string;
    await browser.waitUntil(async () => {
        const contexts = (await browser.getContexts()).map(context => typeof context === "string" ? context : context.id);
        webView = contexts.filter(context => context.startsWith("WEBVIEW")).pop();
        return webView != null;
    }, { timeout: 120000, interval: 1000 });
    await browser.switchContext(webView);
}

async function inNativeContext<T>(action: () => Promise<T>): Promise<T> {
    await browser.switchContext("NATIVE_APP");
    try {
        return await action();
    } finally {
        await switchToWebView();
    }
}
