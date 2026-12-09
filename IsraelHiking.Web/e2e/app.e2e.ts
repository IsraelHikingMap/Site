import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

import { createHelper } from "./create-helper";
import { MapeakDriver } from "./mapeak-driver";

// The tests run in order on one app, each one starting where the previous one left it, on the platform in PLATFORM
const driver = new MapeakDriver(await createHelper(process.env.PLATFORM));
const POINT_TITLE = "My point";

describe(`mapeak on ${driver.platform}`, () => {
    beforeEach(({ task, onTestFailed }) => {
        onTestFailed(() => driver.saveFailure(task.name));
    });

    // Starting a simulator and building and launching WebDriverAgent take up to a quarter of an hour on the runners of the CI
    beforeAll(async () => {
        await driver.connect();
    }, 900000);

    afterAll(async () => {
        await driver.stop();
    });

    it("starts a clean app", async () => {
        await driver.start();
    });

    it("adds a point, opens it and deletes it", async () => {
        await driver.addPoint(POINT_TITLE);
        await driver.openPoint(POINT_TITLE);
        await driver.deletePoint(POINT_TITLE);
    });

    it.runIf(driver.canPickImages)("adds a point with an image from the gallery and deletes it", async () => {
        await driver.addPoint(POINT_TITLE);
        await driver.openPoint(POINT_TITLE);
        await driver.addImageFromGallery();
        await driver.savePointWithImage(POINT_TITLE);
        await driver.deletePoint(POINT_TITLE);
    });

    it.runIf(driver.canTakePhotos)("adds a point with a photo from the camera and deletes it", async () => {
        await driver.addPoint(POINT_TITLE);
        await driver.openPoint(POINT_TITLE);
        await driver.addImageFromCamera();
        await driver.savePointWithImage(POINT_TITLE);
        await driver.deletePoint(POINT_TITLE);
    });

    it("plans a route", async () => {
        await driver.planRoute();
    });

    it.runIf(driver.canExportFiles)("exports the route", async () => {
        await driver.exportRoute("Route.gpx");
    });

    it("opens a link to a route while the app is running", async () => {
        await driver.openRouteLink("Linked-route");
        await driver.expectPrivateRoute("Linked-route");
    });

    it.runIf(driver.canCloseApp)("opens a link to a route that starts the app", async () => {
        await driver.closeApp();
        await driver.openRouteLink("Cold-linked-route");
        await driver.expectPrivateRoute("Cold-linked-route");
    });
});
