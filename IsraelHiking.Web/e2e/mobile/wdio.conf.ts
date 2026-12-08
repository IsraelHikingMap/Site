import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const platform = process.env.PLATFORM;
const resultsDir = process.env.E2E_RESULTS_DIR ?? join(import.meta.dirname, "results");

/**
 * The capabilities of each platform. The app is started by the tests and not by Appium, so a test owns the state it
 * starts from. On iOS the web view of the app is listed by the name of its executable, and not by its bundle id.
 */
const capabilities = {
    android: {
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
    },
    ios: {
        platformName: "iOS",
        "appium:automationName": "XCUITest",
        "appium:udid": process.env.UDID,
        "appium:bundleId": "com.mapeak",
        "appium:noReset": true,
        "appium:autoLaunch": false,
        "appium:additionalWebviewBundleIds": ["process-App"],
        "appium:wdaLaunchTimeout": 600000,
        "appium:wdaConnectionTimeout": 600000,
        "appium:newCommandTimeout": 600
    }
};

if (platform !== "android" && platform !== "ios") {
    throw new Error(`PLATFORM has to be android or ios, got ${platform}`);
}

export const config: WebdriverIO.Config = {
    runner: "local",
    specs: ["./specs/**/*.e2e.ts"],
    maxInstances: 1,
    capabilities: [capabilities[platform]],
    logLevel: "warn",
    outputDir: resultsDir,
    waitforTimeout: 30000,
    connectionRetryTimeout: 600000,
    connectionRetryCount: 1,
    services: [
        ["appium", {
            args: {
                allowInsecure: "uiautomator2:chromedriver_autodownload",
                log: join(resultsDir, "appium.log"),
                logLevel: "debug"
            }
        }]
    ],
    framework: "mocha",
    reporters: ["spec"],
    mochaOpts: {
        ui: "bdd",
        timeout: 600000,
        bail: true
    },
    afterTest: async (test, _context, result) => {
        if (result.passed) {
            return;
        }
        await saveFailure(test.title.replace(/[^a-z0-9]+/gi, "-"));
    }
};

/**
 * Saves what the device showed when a test failed: the screenshot of the native context, since the one of a web view
 * leaves out a screen of the system that covers it, and the page of both contexts.
 */
async function saveFailure(name: string) {
    mkdirSync(resultsDir, { recursive: true });
    const webView = await browser.getContext();
    await browser.switchContext("NATIVE_APP");
    await browser.saveScreenshot(join(resultsDir, `${name}.png`));
    writeFileSync(join(resultsDir, `${name}.native.xml`), await browser.getPageSource());
    if (typeof webView === "string" && webView.startsWith("WEBVIEW")) {
        await browser.switchContext(webView);
        writeFileSync(join(resultsDir, `${name}.web.html`), await browser.getPageSource());
    }
}
