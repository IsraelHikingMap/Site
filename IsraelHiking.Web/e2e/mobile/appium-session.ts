import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { remote, type ChainablePromiseElement } from "webdriverio";

import { LOCATION, type AppElement } from "../app-helper";
import { APPIUM_PORT, RESULTS_DIR } from "../global-setup";

/**
 * A session of Appium with the app, which the helpers of Android and iOS drive it through: the app through its web
 * view, the way a browser test would, and the screens of the system - permissions, the photo picker, the camera and
 * the share sheet - through the native driver of the platform. The web view is only reachable in a build that was
 * synced with MAPEAK_E2E=true.
 */
export class AppiumSession {
    public driver: Awaited<ReturnType<typeof remote>>;

    /**
     * @param capabilities of the session, in which the app is started by the tests, so they own the state it is in.
     * @param appId the app is known by on the platform, as the mobile commands of its driver take it.
     */
    constructor(
        private readonly capabilities: WebdriverIO.Capabilities & Record<string, unknown>,
        private readonly appId: Record<string, string>) { }

    /** Starts the session at {@link LOCATION}, without starting the app. */
    public async start() {
        this.driver = await remote({
            hostname: "127.0.0.1",
            port: APPIUM_PORT,
            logLevel: "warn",
            waitforTimeout: 30000,
            connectionRetryTimeout: 600000,
            connectionRetryCount: 1,
            capabilities: this.capabilities
        });
        await this.driver.setGeoLocation({ ...LOCATION, altitude: 0 });
    }

    public async stop() {
        await this.driver?.deleteSession();
    }

    public async activateApp() {
        await this.driver.execute("mobile: activateApp", this.appId);
    }

    public async terminateApp() {
        await this.driver.execute("mobile: terminateApp", this.appId);
    }

    public element(xpath: string): AppElement {
        const element = this.driver.$(xpath);
        return {
            click: async () => {
                await element.waitForClickable();
                await element.click();
            },
            fill: async (text: string) => {
                await element.waitForDisplayed();
                await element.setValue(text);
            },
            text: () => element.getText(),
            exists: () => element.isExisting(),
            isDisplayed: () => element.isDisplayed(),
            waitForDisplayed: async (timeout?: number) => {
                await element.waitForDisplayed({ timeout });
            },
            waitForGone: async () => {
                await element.waitForExist({ reverse: true });
            }
        };
    }

    public async clickOnMap(x: number, y: number) {
        const map = this.driver.$(".maplibregl-canvas");
        const size = await map.getSize();
        await map.click({ x: Math.round(size.width * (x - 0.5)), y: Math.round(size.height * (y - 0.5)) });
    }

    public async address() {
        return this.driver.getUrl();
    }

    /** Taps on an element of a screen of the system, where there is no telling whether it is clickable. */
    public async tap(element: ChainablePromiseElement, timeout?: number) {
        await element.waitForDisplayed({ timeout });
        await element.click();
    }

    /** Runs an action on the screens of the system, and goes back to the web view of the app, which may be a new one. */
    public async inNativeContext<T>(action: () => Promise<T>): Promise<T> {
        await this.driver.switchContext("NATIVE_APP");
        try {
            return await action();
        } finally {
            await this.switchToWebView();
        }
    }

    /**
     * Switches to the web view of the app, waiting for it to be there. A web view of an app that was started again is
     * a new one, and on iOS it is named after the new process, so the last one listed is taken. The connection of the
     * driver to the Web Inspector of a simulator can stop reporting apps for minutes, and it is only made again with a
     * new session, so the session is started again once when the web view does not show up.
     */
    public async switchToWebView() {
        await this.trySwitchToWebView(60000).catch(async () => {
            await this.stop();
            await this.start();
            await this.trySwitchToWebView(120000);
        });
    }

    /**
     * A web view whose page is busy, such as while the app resizes an image, does not answer the driver for a while and
     * is not there to switch to even though it was just listed, so the switch is tried again until it works.
     */
    private async trySwitchToWebView(timeout: number) {
        await this.driver.waitUntil(async () => {
            const contexts = (await this.driver.getContexts()).map(context => typeof context === "string" ? context : context.id);
            const webView = contexts.filter(context => context.startsWith("WEBVIEW")).pop();
            return webView != null && await this.driver.switchContext(webView).then(() => true, () => false);
        }, { timeout, interval: 1000 });
    }

    /**
     * Saves what the device showed when a test failed: the screenshot of the native context, since the one of a web
     * view leaves out a screen of the system that covers it, and the page of both contexts.
     */
    public async saveFailure(name: string) {
        if (!this.driver) {
            return;
        }
        mkdirSync(RESULTS_DIR, { recursive: true });
        const webView = await this.driver.getContext();
        await this.driver.switchContext("NATIVE_APP");
        await this.driver.saveScreenshot(join(RESULTS_DIR, `${name}.png`));
        writeFileSync(join(RESULTS_DIR, `${name}.native.xml`), await this.driver.getPageSource());
        if (typeof webView === "string" && webView.startsWith("WEBVIEW")) {
            await this.driver.switchContext(webView);
            writeFileSync(join(RESULTS_DIR, `${name}.web.html`), await this.driver.getPageSource());
        }
    }
}
