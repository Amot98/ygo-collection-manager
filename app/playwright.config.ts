import { defineConfig, devices } from "@playwright/test";

/**
 * Screens on the simulated core, in the web build (`npm run build:web`).
 * Chromium stands in for WebView2 (Windows), WebKit for the macOS and Linux WebViews.
 * `npm run check` runs Chromium only: Windows is the one platform shipped, and WebKit took two
 * thirds of the run. `npm run test:e2e:webkit` runs WebKit; `--update-snapshots` updates both.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: true,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:4173",
    viewport: { width: 1440, height: 900 },
    locale: "fr-FR",
    contextOptions: { reducedMotion: "reduce" },
    trace: "retain-on-failure",
  },
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled" } },
  snapshotPathTemplate: "{testDir}/__screenshots__/{projectName}/{testFilePath}/{arg}{ext}",
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: "npx vite preview --outDir dist-web --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: false,
  },
});
