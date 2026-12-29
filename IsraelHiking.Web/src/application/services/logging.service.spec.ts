import { describe, beforeEach, it, expect, vi } from "vitest";
import { TestBed } from "@angular/core/testing";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import Dexie from "dexie";

import { LoggingService } from "./logging.service";
import { LogDatabaseService } from "./log-database.service";
import { LogFilesService } from "./log-files.service";
import type { LogLine } from "./log-storage";
import { RunningContextService } from "./running-context.service";
import { HttpErrorResponse } from "@angular/common/http";

/**
 * Empties the log database instead of deleting it, deleting it is blocked for as long as the
 * service of the previous test still holds a connection to it, which prints a warning.
 */
async function clearLogs() {
    const database = new Dexie("Logging");
    database.version(2).stores({
        logging: "++, date",
        gpsLogging: "++, date"
    });
    await database.table("logging").clear();
    await database.table("gpsLogging").clear();
    database.close();
}

/** Removes the log files, which the filesystem plugin keeps in the browser when it is not on a device */
async function deleteLogFiles() {
    for (const path of ["log.txt", "log-previous.txt", "gps-log.txt", "gps-log-previous.txt"]) {
        await Filesystem.deleteFile({ path, directory: Directory.Library }).catch(() => { });
    }
}

function createServiceOnDevice(): LoggingService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            LoggingService,
            { provide: RunningContextService, useValue: { isCapacitor: true } }
        ]
    });
    return TestBed.inject(LoggingService);
}

describe("LoggingService", () => {

    let service: LoggingService;

    beforeEach(async () => {
        await clearLogs();
        TestBed.configureTestingModule({
            imports: [],
            providers: [
                LoggingService,
                { provide: RunningContextService, useValue: { isProduction: false } }
            ]
        });

        service = TestBed.inject(LoggingService);
        await service.initialize(false);
    });

    it("Should log info and returned logged data", async () => {
        await service.info("Hello!");

        const logs = await service.getLog();

        expect(logs.split("\n").length).toBe(1);
    });

    it("Should log info and returned logged data", async () => {
        await service.warning("Hello!");

        const logs = await service.getLog();

        expect(logs.split("\n").length).toBe(1);
    });

    it("Should log error and returned logged data", async () => {
        await service.error("Hello!");

        const logs = await service.getLog();

        expect(logs.split("\n").length).toBe(1);
    });

    it("Should keep the gps channel apart from the general log", async () => {
        await service.info("General!");
        await service.info("Position!", "gps");

        const logs = await service.getLog();
        const gpsLogs = await service.getLog("gps");

        expect(logs.split("\n").length).toBe(1);
        expect(logs).toContain("General!");
        expect(gpsLogs.split("\n").length).toBe(1);
        expect(gpsLogs).toContain("Position!");
    });

    it("Should keep the log in files on a device, newest line first, with each channel apart", async () => {
        await deleteLogFiles();
        service = createServiceOnDevice();
        await service.initialize(false);

        service.info("First!");
        service.info("Second!\nwith a line break");
        service.info("Position!", "gps");

        const logs = await service.getLog();
        expect(logs.indexOf("Second!\nwith a line break")).toBeGreaterThan(-1);
        expect(logs.indexOf("First!")).toBeGreaterThan(logs.indexOf("Second!"));
        expect(logs).not.toContain("Position!");
        expect(await service.getLog("gps")).toContain("Position!");
    });

    it("Should give the same log from the files as from the database", async () => {
        await deleteLogFiles();
        const files = TestBed.inject(LogFilesService);
        const database = TestBed.inject(LogDatabaseService);
        expect(await files.getLines("general")).toEqual([""]);
        const messages = ["first", "with\na line break", "עברית", "", "same time", "ends with a line break\n", "ends with spaces  "];
        const logLines = messages.map((message, index) => ({
            date: new Date(Date.UTC(2026, 11, 27, 7, 40, Math.min(index, 4))),
            level: (["info", "warn", "error"] as const)[index % 3],
            message
        } as LogLine));

        for (const logLine of logLines) {
            await files.write(logLine, "general");
            await database.write(logLine, "general");
        }

        const lines = await files.getLines("general");
        expect(lines.length).toBe(messages.length);
        expect(lines).toEqual(await database.getLines("general"));
    });

    it("Should start a new file on a device when the current one is full and keep the previous one", async () => {
        await deleteLogFiles();
        service = createServiceOnDevice();
        await service.initialize(false);

        service.info("Old! " + "a".repeat(2 * 1024 * 1024));
        await service.getLog();
        service.info("New!");

        const logs = await service.getLog();
        expect(logs).toContain("Old!");
        expect(logs).toContain("New!");
        const currentFile = await Filesystem.stat({ path: "log.txt", directory: Directory.Library });
        expect(currentFile.size).toBeLessThan(100);
    });

    it("Should count what a previous run of the app wrote to the file on a device", async () => {
        await deleteLogFiles();
        await Filesystem.writeFile({
            path: "log.txt", directory: Directory.Library, encoding: Encoding.UTF8,
            data: "2026-12-01 00:00:00 |  INFO | Old!" + "a".repeat(2 * 1024 * 1024) + "\n"
        });
        service = createServiceOnDevice();
        await service.initialize(false);

        service.info("Fills it!");
        await service.getLog();
        service.info("New!");

        expect(await service.getLog()).toContain("Old!");
        const currentFile = await Filesystem.stat({ path: "log.txt", directory: Directory.Library });
        expect(currentFile.size).toBeLessThan(100);
    });

    it("Should move the log of the database to the files on a device", async () => {
        await deleteLogFiles();
        service.info("From the database!");
        service.info("Position from the database!", "gps");
        await service.getLog("gps");
        service = createServiceOnDevice();

        await service.initialize(false);
        service.info("From the file!");

        await vi.waitFor(async () => expect(await service.getLog()).toContain("From the database!"));
        const logs = await service.getLog();
        expect(logs.indexOf("From the database!")).toBeGreaterThan(logs.indexOf("From the file!"));
        await vi.waitFor(async () => expect(await service.getLog("gps")).toContain("Position from the database!"));
    });

    it("Should classify regular error as server", async () => {
        const typeAndMessage = service.getErrorTypeAndMessage(new Error());
        expect(typeAndMessage.type).toBe("server");
    });

    it("Should classify timeout error", async () => {
        const timeoutError = new Error();
        timeoutError.name = "TimeoutError";
        const typeAndMessage = service.getErrorTypeAndMessage(timeoutError);
        expect(typeAndMessage.type).toBe("timeout");
    });

    it("Should classify client side error", async () => {
        const clientError = new HttpErrorResponse({ status: 0 });
        const typeAndMessage = service.getErrorTypeAndMessage(clientError);
        expect(typeAndMessage.type).toBe("client");
    });

    it("Should classify server side error and return status code", async () => {
        const timeoutError = new HttpErrorResponse({
            status: 404
        });
        const typeAndMessage = service.getErrorTypeAndMessage(timeoutError);
        expect(typeAndMessage.statusCode).toBe(404);
        expect(typeAndMessage.type).toBe("server");
    });

});