/**
 * Logs are split into channels, each stored and trimmed on its own, so that the high volume of GPS and recording
 * lines a long recording produces can't push the general log out.
 */
export type LogChannel = "general" | "gps";

export type LogLine = {
    date: Date;
    message: string;
    level: "debug" | "info" | "error" | "warn";
};

/**
 * Where the log is kept. Each channel is capped on its own, and the caps together are what a mail provider takes as
 * attachments - 25MB for gmail, which base64 reaches at around 18MB of text. Most of that budget goes to the gps
 * channel, whose lines are both longer - around 165 bytes against 120 - and far more frequent: a recording writes two
 * of them for every position it keeps.
 */
export interface LogStorage {
    /** Never fails, as a log line that could not be stored is not worth failing over */
    write(logLine: LogLine, channel: LogChannel): Promise<void>;
    /** The lines of the channel, newest first */
    getLines(channel: LogChannel): Promise<string[]>;
}

export function logLineToString(logLine: LogLine): string {
    const dateString = new Date(logLine.date.getTime() - (logLine.date.getTimezoneOffset() * 60 * 1000))
        .toISOString().replace(/T/, " ").replace(/\..+/, "");
    return dateString + " | " + logLine.level.padStart(5).toUpperCase() + " | " + logLine.message;
}
