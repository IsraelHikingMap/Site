/** An element of the page of the app, found by the helper of the platform the tests run on. */
export interface AppElement {
    click(): Promise<void>;
    fill(text: string): Promise<void>;
    text(): Promise<string>;
    exists(): Promise<boolean>;
    isDisplayed(): Promise<boolean>;
    waitForDisplayed(timeout?: number): Promise<void>;
    waitForGone(): Promise<void>;
}

/** The place the app is opened at, which the tests click around. */
export const LOCATION = { latitude: 31.7734, longitude: 35.2106 };

/**
 * Everything the end to end tests need from the framework and the platform they run on, with nothing about mapeak in
 * it - that is in MapeakDriver. What only some platforms can do is optional.
 */
export interface AppHelper {
    readonly platform: "web" | "android" | "ios";

    /**
     * Connects to the browser or the device the app runs on, which on a slow machine takes minutes the tests should
     * not be timed by.
     */
    connect(): Promise<void>;

    /** Opens a clean app at {@link LOCATION}, granting what the platform asks for before the app shows. */
    launch(): Promise<void>;

    stop(): Promise<void>;

    element(xpath: string): AppElement;

    /** Clicks on the map at a point given in parts of its width and height from its top left corner. */
    clickOnMap(x: number, y: number): Promise<void>;

    /** The address the app is at, which follows the map. */
    address(): Promise<string>;

    /** Opens a link to mapeak.com, given by its path, the way the platform hands one to the app. */
    openLink(path: string): Promise<void>;

    /** Saves what the screen showed when a test failed, under the name of the test. */
    saveFailure(name: string): Promise<void>;

    /** Picks the image the tests put on the device in the picker of the system the app opened. */
    pickImageFromGallery?(): Promise<void>;

    /** Takes a photo with the camera the app opened. */
    takePhoto?(): Promise<void>;

    /** Closes the app, so the next link starts it. */
    closeApp?(): Promise<void>;

    /** Expects the file that the given action saves to be handed to the user under the given name. */
    expectSavedFile?(fileName: string, save: () => Promise<void>): Promise<void>;

    /** Closes what the platform left over the app after it handed the app an image. */
    returnToApp?(): Promise<void>;
}
