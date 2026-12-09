import type { AppHelper } from "./app-helper";

/**
 * Creates the helper of the platform the tests run on. The helpers are imported only when they are used, as the
 * packages of the apps are installed only where the apps are tested.
 */
export async function createHelper(platform: string): Promise<AppHelper> {
    switch (platform) {
        case "web":
            return new (await import("./web/playwright-helper")).PlaywrightHelper();
        case "android":
            return new (await import("./mobile/android-helper")).AndroidHelper();
        case "ios":
            return new (await import("./mobile/ios-helper")).IosHelper();
        default:
            throw new Error(`PLATFORM has to be web, android or ios, got ${platform}`);
    }
}
