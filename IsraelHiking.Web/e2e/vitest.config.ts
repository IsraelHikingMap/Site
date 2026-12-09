import { defineConfig } from "vitest/config";

/**
 * The end to end tests, which run on the platform in PLATFORM - web, android or ios. They run in order on one app, so a
 * failed one stops the ones after it, which would start from where it left the app.
 */
export default defineConfig({
    root: import.meta.dirname,
    test: {
        include: ["app.e2e.ts"],
        globalSetup: ["global-setup.ts"],
        testTimeout: 600000,
        hookTimeout: 120000,
        bail: 1
    }
});
