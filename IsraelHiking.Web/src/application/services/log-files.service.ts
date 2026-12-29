import { inject, Service } from "@angular/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";

import { LogDatabaseService } from "./log-database.service";
import { logLineToString } from "./log-storage";
import type { LogChannel, LogLine, LogStorage } from "./log-storage";

type LogFiles = {
    fileName: string;
    /** The file the full one is renamed to when a new one is started */
    previousFileName: string;
    maxFileSize: number;
};

/**
 * Keeps the log of a device in files, since the system can delete the storage of the web view. A channel holds up to
 * two files of the maximal size, the current one and the previous one.
 */
@Service()
export class LogFilesService implements LogStorage {
    private static readonly CHANNELS: Record<LogChannel, LogFiles> = {
        general: { fileName: "log.txt", previousFileName: "log-previous.txt", maxFileSize: 2 * 1024 * 1024 },
        gps: { fileName: "gps-log.txt", previousFileName: "gps-log-previous.txt", maxFileSize: 7 * 1024 * 1024 }
    };
    /** Where a line ends and another one starts, as a message can have line breaks of its own */
    private static readonly LINES_SEPARATOR = /\n(?=\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \| )/;

    private readonly logDatabaseService = inject(LogDatabaseService);

    private readonly linesToWrite: Record<LogChannel, string[]> = { general: [], gps: [] };
    private readonly fileWrites: Partial<Record<LogChannel, Promise<void>>> = {};
    /** Read from the device once and counted from there, so that writing a line does not have to ask for it */
    private readonly fileSizes: Partial<Record<LogChannel, number>> = {};

    /**
     * Moves the log that was kept in the database, before it was kept in files, to the previous file of each channel.
     * HM TODO: remove 31.06.2027
     */
    public async migrateFromDatabase(): Promise<void> {
        try {
            if (!(await this.logDatabaseService.exists())) {
                return;
            }
            for (const channel of Object.keys(LogFilesService.CHANNELS) as LogChannel[]) {
                const lines = await this.logDatabaseService.getLines(channel);
                await Filesystem.writeFile({
                    path: LogFilesService.CHANNELS[channel].previousFileName,
                    data: lines.reverse().map(l => l + "\n").join(""),
                    directory: Directory.Library,
                    encoding: Encoding.UTF8
                });
            }
            await this.logDatabaseService.delete();
        } catch (ex) {
            const message = `[Logging] Failed to move the log from the database to files: ${(ex as Error).message}`;
            await this.write({ date: new Date(), level: "warn", message }, "general");
        }
    }

    public async write(logLine: LogLine, channel: LogChannel): Promise<void> {
        this.linesToWrite[channel].push(logLineToString(logLine));
        this.fileWrites[channel] ??= this.writeWaitingLines(channel);
        await this.fileWrites[channel];
    }

    public async getLines(channel: LogChannel): Promise<string[]> {
        await this.fileWrites[channel];
        const { fileName, previousFileName } = LogFilesService.CHANNELS[channel];
        const content = await this.readFile(previousFileName) + await this.readFile(fileName);
        return content.replace(/\n$/, "").split(LogFilesService.LINES_SEPARATOR).reverse();
    }

    /**
     * Writes the waiting lines one batch at a time, where the lines that are logged during a write are the next batch.
     */
    private async writeWaitingLines(channel: LogChannel): Promise<void> {
        const { fileName, previousFileName, maxFileSize } = LogFilesService.CHANNELS[channel];
        this.fileSizes[channel] ??= await this.getFileSize(fileName);
        while (this.linesToWrite[channel].length > 0) {
            const data = this.linesToWrite[channel].splice(0).map(l => l + "\n").join("");
            try {
                await Filesystem.appendFile({ path: fileName, directory: Directory.Library, data, encoding: Encoding.UTF8 });
                this.fileSizes[channel] += data.length;
                if (this.fileSizes[channel] > maxFileSize) {
                    await Filesystem.rename({ from: fileName, to: previousFileName, directory: Directory.Library });
                    this.fileSizes[channel] = 0;
                }
            } catch {
                // a log line that could not be stored is not worth failing over
            }
        }
        this.fileWrites[channel] = undefined;
    }

    private async getFileSize(path: string): Promise<number> {
        try {
            return (await Filesystem.stat({ path, directory: Directory.Library })).size;
        } catch {
            return 0;
        }
    }

    /** The content of a log file, which is empty when it was not created yet */
    private async readFile(path: string): Promise<string> {
        try {
            const file = await Filesystem.readFile({ path, directory: Directory.Library, encoding: Encoding.UTF8 });
            return file.data as string;
        } catch {
            return "";
        }
    }
}
