import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import { join } from "node:path";

export const RESULTS_DIR = join(import.meta.dirname, "results");
export const WEB_ADDRESS = "http://localhost:4173";
export const APPIUM_PORT = 4723;

/**
 * Starts what the tests of the platform talk to and stops it once they are done: for the web, a server of the output
 * of build:web-e2e, which uses the production server, and for the apps, Appium. Appium downloads the Chromedriver of
 * the version of the web view of the emulator, which it only does when allowed.
 */
export default async function globalSetup() {
    mkdirSync(RESULTS_DIR, { recursive: true });
    const server = process.env.PLATFORM === "web" ? startWebServer() : startAppium();
    await waitFor(process.env.PLATFORM === "web" ? `${WEB_ADDRESS}/index.csr.html` : `http://127.0.0.1:${APPIUM_PORT}/status`);
    return () => {
        server.kill();
    };
}

/** The addresses of the map have dots in them, which are taken for a file extension without --no-ignores. */
function startWebServer(): ChildProcess {
    const root = process.env.E2E_WEB_ROOT ?? join(import.meta.dirname, "..", "wwwroot");
    return spawn(join(import.meta.dirname, "..", "node_modules", ".bin", "sirv"),
        [root, "--single", "index.csr.html", "--no-ignores", "--port", "4173", "--quiet"], { stdio: "inherit" });
}

/** Appium finds its drivers in the package of the folder it starts in. */
function startAppium(): ChildProcess {
    const output = openSync(join(RESULTS_DIR, "appium.out.log"), "w");
    return spawn(join(import.meta.dirname, "mobile", "node_modules", ".bin", "appium"), [
        "--port", `${APPIUM_PORT}`,
        "--allow-insecure", "uiautomator2:chromedriver_autodownload",
        "--log", join(RESULTS_DIR, "appium.log"),
        "--log-level", "debug"
    ], { cwd: join(import.meta.dirname, "mobile"), stdio: ["ignore", output, output] });
}

async function waitFor(address: string) {
    for (let attempt = 0; attempt < 300; attempt++) {
        const response = await fetch(address).catch((): Response => null);
        if (response?.ok) {
            return;
        }
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw new Error(`${address} did not answer within five minutes`);
}
