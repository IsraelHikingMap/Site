import { HttpErrorResponse } from "@angular/common/http";
import { inject, Service } from "@angular/core";

import { RunningContextService } from "./running-context.service";
import { LogDatabaseService } from "./log-database.service";
import { LogFilesService } from "./log-files.service";
import { logLineToString } from "./log-storage";
import type { LogChannel, LogLine, LogStorage } from "./log-storage";

export type ErrorType = "timeout" | "client" | "server";

export type ErrorTypeAndMessage = {
    type: ErrorType;
    message: string;
    statusCode?: number;
};

@Service()
export class LoggingService {
    private readonly runningContextService = inject(RunningContextService);
    private readonly logFilesService = inject(LogFilesService);
    private readonly logDatabaseService = inject(LogDatabaseService);

    private storage: LogStorage;
    private logToConsole: boolean;

    public async initialize(logToConsole = true) {
        this.logToConsole = logToConsole;
        if (this.runningContextService.isCapacitor) {
            this.storage = this.logFilesService;
            this.logFilesService.migrateFromDatabase(); // no need to wait for it to complete
        } else {
            this.storage = this.logDatabaseService;
        }
    }

    public info(message: string, channel: LogChannel = "general") {
        const logLine = {
            date: new Date(),
            level: "info",
            message
        } as LogLine;
        if (this.logToConsole) console.log(logLineToString(logLine));
        this.storage?.write(logLine, channel);
    }

    public error(message: string, channel: LogChannel = "general") {
        const logLine = {
            date: new Date(),
            level: "error",
            message
        } as LogLine;
        if (this.logToConsole) console.error(logLineToString(logLine));
        this.storage?.write(logLine, channel);
    }

    public warning(message: string, channel: LogChannel = "general") {
        const logLine = {
            date: new Date(),
            level: "warn",
            message
        } as LogLine;
        if (this.logToConsole) console.warn(logLineToString(logLine));
        this.storage?.write(logLine, channel);
    }

    /** The lines of the channel, newest first */
    public async getLog(channel: LogChannel = "general"): Promise<string> {
        return (await this.storage.getLines(channel)).join("\n");
    }

    public getErrorTypeAndMessage(ex: unknown): ErrorTypeAndMessage {
        const typeAndMessage: ErrorTypeAndMessage = {
            type: "server",
            message: (ex as Error).message
        };

        if ((ex as Error).name === "TimeoutError") {
            typeAndMessage.type = "timeout";
        } else if ((ex as HttpErrorResponse).status === 0) {
            typeAndMessage.type = "client";
        } else {
            typeAndMessage.statusCode = (ex as HttpErrorResponse).status;
        }
        return typeAndMessage;
    }
}
