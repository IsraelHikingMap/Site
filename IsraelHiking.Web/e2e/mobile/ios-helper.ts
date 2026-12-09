import type { AppHelper } from "../app-helper";
import { AppiumSession } from "./appium-session";

/**
 * Drives the app on the simulator whose udid is in UDID, which start-ios-simulator.sh made for the tests. Its web view
 * is listed by the name of the executable of the app, and not by its bundle id. The accessibility of a busy simulator
 * can stop answering WebDriverAgent for minutes, so a request to it is given up on after a minute and a half for the
 * next one to try again, instead of holding up every command after it.
 */
export class IosHelper implements AppHelper {
    public readonly platform = "ios";
    private readonly session = new AppiumSession({
        platformName: "iOS",
        "appium:automationName": "XCUITest",
        "appium:udid": process.env.UDID,
        "appium:bundleId": "com.mapeak",
        "appium:noReset": true,
        "appium:autoLaunch": false,
        "appium:additionalWebviewBundleIds": ["process-App"],
        "appium:wdaLaunchTimeout": 600000,
        "appium:wdaConnectionTimeout": 600000,
        "appium:showXcodeLog": true,
        "appium:commandTimeouts": { default: 90000 },
        "appium:newCommandTimeout": 600
    }, { bundleId: "com.mapeak" });

    public connect = () => this.session.start();
    public element = (xpath: string) => this.session.element(xpath);
    public clickOnMap = (x: number, y: number) => this.session.clickOnMap(x, y);
    public address = () => this.session.address();
    public closeApp = () => this.session.terminateApp();
    public saveFailure = (name: string) => this.session.saveFailure(name);
    public stop = () => this.session.stop();

    public async launch() {
        await this.session.activateApp();
        await this.session.tap(this.session.driver.$("-ios predicate string:label == \"Allow While Using App\""), 120000);
        await this.session.switchToWebView();
    }

    /**
     * The e2e build is not signed, so mapeak.com links do not open it - the link is shared into the app instead, which
     * reaches it the same way and is then handled as the link itself.
     */
    public async openLink(path: string) {
        await this.session.inNativeContext(() => this.session.driver.execute("mobile: deepLink", {
            url: `mapeak://share?sharedText=${encodeURIComponent(`https://mapeak.com${path}`)}`,
            bundleId: "com.mapeak"
        }));
    }

    /**
     * The photos of the picker are drawn by another process and are not in the accessibility tree, so the photo is
     * tapped where it is: a simulator comes with six photos, in a grid of three columns, and the one the tests add is
     * the seventh. The done button is only enabled once a photo is selected, which tells that the tap was not lost.
     */
    public async pickImageFromGallery() {
        const driver = this.session.driver;
        await this.session.inNativeContext(async () => {
            await this.session.tap(driver.$(
                "-ios predicate string:type == \"XCUIElementTypeButton\" AND label == \"Allow Full Access\" AND accessible == 1"), 120000);
            const done = driver.$("-ios predicate string:type == \"XCUIElementTypeButton\" AND label == \"Done\"");
            await done.waitForDisplayed({ timeout: 120000 });
            const { width } = await driver.getWindowSize();
            const { y: top } = await driver.$$("-ios predicate string:label BEGINSWITH \"Vertical scroll bar\"")[0].getLocation();
            const cell = width / 3;
            await driver.waitUntil(async () => {
                if (!(await done.isEnabled())) {
                    await driver.execute("mobile: tap", { x: cell / 2, y: top + cell * 2.5 });
                }
                return await done.waitForEnabled({ timeout: 5000 }).catch(() => false);
            }, { timeout: 60000 });
            await done.click();
        });
    }
}
