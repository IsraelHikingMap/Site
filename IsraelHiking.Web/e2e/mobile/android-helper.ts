import type { ChainablePromiseElement } from "webdriverio";

import type { AppHelper } from "../app-helper";
import { AppiumSession } from "./appium-session";

/** Drives the app on the emulator whose serial is in ANDROID_SERIAL, which keeps a phone that is plugged in out of it. */
export class AndroidHelper implements AppHelper {
    public readonly platform = "android";
    private readonly session = new AppiumSession({
        platformName: "Android",
        "appium:automationName": "UiAutomator2",
        "appium:udid": process.env.ANDROID_SERIAL,
        "appium:appPackage": "com.mapeak",
        "appium:appActivity": ".MainActivity",
        "appium:noReset": true,
        "appium:autoLaunch": false,
        "appium:chromedriverAutodownload": true,
        "appium:adbExecTimeout": 120000,
        "appium:uiautomator2ServerLaunchTimeout": 120000,
        "appium:uiautomator2ServerInstallTimeout": 120000,
        "appium:newCommandTimeout": 600
    }, { appId: "com.mapeak" });

    public connect = () => this.session.start();
    public element = (xpath: string) => this.session.element(xpath);
    public clickOnMap = (x: number, y: number) => this.session.clickOnMap(x, y);
    public address = () => this.session.address();
    public closeApp = () => this.session.terminateApp();
    public saveFailure = (name: string) => this.session.saveFailure(name);
    public stop = () => this.session.stop();

    /**
     * The permissions are left for the app to ask for, since asking for them is where a wrong R8 configuration takes
     * the app down. The notifications of the background location are asked for right after the location itself.
     */
    public async launch() {
        await this.session.driver.execute("mobile: clearApp", { appId: "com.mapeak" });
        await this.session.activateApp();
        await this.tap(this.byText("While using the app"), 120000);
        await this.tap(this.byText("Allow"));
        await this.session.switchToWebView();
    }

    /** The link is handed to the app itself, since the e2e build is not signed with the key mapeak.com verifies. */
    public async openLink(path: string) {
        await this.session.inNativeContext(() =>
            this.session.driver.execute("mobile: deepLink", { url: `https://mapeak.com${path}`, package: "com.mapeak" }));
    }

    /** A tap on the photo while the picker is still opening is lost, and the add button only shows once one is selected. */
    public async pickImageFromGallery() {
        await this.session.inNativeContext(async () => {
            const photo = this.session.driver.$("android=new UiSelector().descriptionStartsWith(\"Photo taken on\")");
            const add = this.session.driver.$("android=new UiSelector().textStartsWith(\"Add\")");
            await this.session.driver.waitUntil(async () => {
                if (!(await add.isDisplayed())) {
                    await this.tap(photo);
                }
                return await add.waitForDisplayed({ timeout: 5000 }).catch(() => false);
            }, { timeout: 60000 });
            await this.tap(add);
        });
    }

    /**
     * Taking a photo asks for the camera permission, which a wrong R8 configuration crashes on. A tap on the shutter
     * while the camera is still starting takes no photo, and the done button only shows once one is taken.
     */
    public async takePhoto() {
        await this.session.inNativeContext(async () => {
            await this.tap(this.byText("While using the app"));
            const shutter = this.session.driver.$("id=com.android.camera2:id/shutter_button");
            const done = this.session.driver.$("id=com.android.camera2:id/done_button");
            await this.session.driver.waitUntil(async () => {
                if (!(await done.isDisplayed())) {
                    await this.tap(shutter);
                }
                return await done.waitForDisplayed({ timeout: 10000 }).catch(() => false);
            }, { timeout: 90000 });
            await this.tap(done);
        });
    }

    /** A saved file is handed to the share sheet, which is closed once it shows the file. */
    public async expectSavedFile(fileName: string, save: () => Promise<void>) {
        await save();
        await this.session.inNativeContext(async () => {
            await this.waitForDisplayed(this.session.driver.$(`android=new UiSelector().textContains("${fileName}")`));
            await this.session.driver.back();
        });
    }

    /**
     * The camera plugin opens its loading screen over the app while it gets an image, and when the image is ready
     * before that screen is, the screen stays open and blocks the app until it is closed with back. The web view goes
     * on being driven behind it, so it is closed here as a user would, before it gets in the way of the next step.
     */
    public async returnToApp() {
        await this.session.inNativeContext(async () => {
            await this.session.driver.waitUntil(async () => {
                await this.dismissNotResponding();
                const activity = await this.session.driver.getCurrentActivity();
                if (activity.endsWith("LoadingActivity")) {
                    await this.session.driver.back();
                }
                return activity.endsWith(".MainActivity");
            }, { timeout: 30000, interval: 1000 });
        });
    }

    private byText(text: string) {
        return this.session.driver.$(`android=new UiSelector().text("${text}")`);
    }

    /** A dialog of the system can be drawn again between finding a button and tapping it, so the tap is tried again. */
    private async tap(element: ChainablePromiseElement, timeout?: number) {
        await this.waitForDisplayed(element, timeout);
        await this.session.driver.waitUntil(() => element.click().then(() => true, () => false), { timeout: 10000, interval: 1000 });
    }

    private async waitForDisplayed(element: ChainablePromiseElement, timeout = 30000) {
        const selector = await element.selector;
        await this.session.driver.waitUntil(async () => {
            await this.dismissNotResponding();
            return await element.isDisplayed();
        }, { timeout, interval: 1000, timeoutMsg: `${selector} was not displayed after ${timeout}ms` });
    }

    /**
     * An app on an emulator that is busy can stop responding, and the dialog of the system that says so covers whatever
     * screen is open - it is told to wait, as a user would. The tests are about what the app does and not how fast it
     * does it on a slow emulator, so mapeak's own dialog is waited on too, with a warning that it showed.
     */
    private async dismissNotResponding() {
        const notResponding = this.session.driver.$("android=new UiSelector().textMatches(\".* isn.t responding$\")");
        if (await notResponding.isDisplayed()) {
            const title = await notResponding.getText();
            if (title.startsWith("Mapeak ")) {
                console.warn(`${title} - the main thread of the app was blocked for more than five seconds`);
            }
            await this.byText("Wait").click();
        }
    }
}
