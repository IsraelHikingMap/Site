import { Service } from "@angular/core";
import Dexie from "dexie";

import { logLineToString } from "./log-storage";
import type { LogChannel, LogLine, LogStorage } from "./log-storage";

/**
 * Keeps the log of the browser in a database, a table for each channel.
 */
@Service()
export class LogDatabaseService implements LogStorage {
    private static readonly LOGGING_DB_NAME = "Logging";
    private static readonly CHANNELS: Record<LogChannel, { table: string; maxLogLines: number }> = {
        general: { table: "logging", maxLogLines: 20000 },
        gps: { table: "gpsLogging", maxLogLines: 70000 }
    };

    private readonly database = new Dexie(LogDatabaseService.LOGGING_DB_NAME);
    private readonly channelsBeingReduced = new Set<LogChannel>();

    constructor() {
        this.database.version(2).stores({
            logging: "++, date",
            gpsLogging: "++, date"
        });
    }

    public async write(logLine: LogLine, channel: LogChannel): Promise<void> {
        try {
            await this.database.table(LogDatabaseService.CHANNELS[channel].table).add({
                message: logLine.message,
                date: logLine.date,
                level: logLine.level
            });
            await this.reduceStoredLogLinesIfNeeded(channel);
        } catch {
            // a log line that could not be stored is not worth failing over
        }
    }

    public async getLines(channel: LogChannel): Promise<string[]> {
        const { table, maxLogLines } = LogDatabaseService.CHANNELS[channel];
        const lines = await this.database.table<LogLine>(table)
            .orderBy("date")
            .reverse().limit(maxLogLines).toArray();
        return lines.map(l => logLineToString(l));
    }

    public exists(): Promise<boolean> {
        return Dexie.exists(LogDatabaseService.LOGGING_DB_NAME);
    }

    public async delete(): Promise<void> {
        await this.database.delete();
    }

    private async reduceStoredLogLinesIfNeeded(channel: LogChannel) {
        if (this.channelsBeingReduced.has(channel)) {
            return;
        }
        const { table, maxLogLines } = LogDatabaseService.CHANNELS[channel];
        const lines = await this.database.table(table).count();
        if (lines <= maxLogLines) {
            return;
        }
        const keysToDelete = await this.database.table(table)
            .orderBy("date")
            .primaryKeys();
        // keep only the newest maxLogLines - 10% to reduce the need to do it every time.
        const linesToKeep = maxLogLines * 0.9;
        keysToDelete.splice(keysToDelete.length - linesToKeep, linesToKeep);
        this.channelsBeingReduced.add(channel);
        try {
            await this.database.table(table).bulkDelete(keysToDelete);
        } finally {
            this.channelsBeingReduced.delete(channel);
        }
    }
}
