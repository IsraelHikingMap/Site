import { defineConfig } from "vitest/config";

/** The end to end tests of the web, which run in node and drive a browser with Playwright, see run.sh. */
export default defineConfig({
    root: import.meta.dirname,
    test: {
        include: ["*.e2e.ts"],
        testTimeout: 120000,
        hookTimeout: 60000
    }
});
