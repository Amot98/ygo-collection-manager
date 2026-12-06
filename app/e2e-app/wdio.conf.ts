/**
 * Smoke tests on the real, built application, through tauri-driver
 * and msedgedriver. Few on purpose: they prove the IPC, the database and the packaging hold;
 * screens are covered by Playwright on the simulated core.
 *
 * Prerequisites: `cargo tauri build` (or `npx tauri build --no-bundle`) and
 * `scripts/setup-app-tests.ps1`. Every run uses a fresh, temporary YGO_HOME — never ~/.ygo.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Server } from "node:http";
import { startUpstream } from "./upstream.ts";

const application = resolve(import.meta.dirname, "../../target/release/ygo.exe");
const nativeDriver = join(process.env.LOCALAPPDATA ?? "", "ygo-dev", "msedgedriver.exe");
// One fresh data folder per spec file (each is its own session of the application).
const homes: string[] = [];
let tauriDriver: ChildProcess | undefined;
let upstream: Server | undefined;

export const config: WebdriverIO.Config = {
  runner: "local",
  specs: ["./specs/**/*.ts"],
  maxInstances: 1,
  hostname: "127.0.0.1",
  port: 4444,
  capabilities: [
    // tauri-driver's own capability, unknown to WebdriverIO's types.
    // Classic WebDriver: scripts run in the page itself, where Tauri's IPC lives (BiDi would
    // evaluate them in a separate realm).
    {
      "tauri:options": { application },
      browserName: "wry",
      "wdio:enforceWebDriverClassic": true,
    } as WebdriverIO.Capabilities,
  ],
  logLevel: "warn",
  reporters: ["spec"],
  framework: "mocha",
  mochaOpts: { ui: "bdd", timeout: 60_000 },

  async onPrepare() {
    for (const [what, path] of [
      ["the built application", application],
      ["msedgedriver (run scripts/setup-app-tests.ps1)", nativeDriver],
    ] as const) {
      if (!existsSync(path)) throw new Error(`Missing ${what}: ${path}`);
    }
    // Workers are started after this hook and inherit the variable.
    const started = await startUpstream();
    upstream = started.server;
    process.env.YGO_UPSTREAM_BASE = started.base;
  },

  onComplete() {
    upstream?.close();
  },

  beforeSession() {
    const home = mkdtempSync(join(tmpdir(), "ygo-app-test-"));
    homes.push(home);
    tauriDriver = spawn("tauri-driver", ["--native-driver", nativeDriver], {
      stdio: [null, process.stdout, process.stderr],
      env: { ...process.env, YGO_HOME: home },
    });
  },

  afterSession() {
    tauriDriver?.kill();
    // The application may still hold its database for a moment after the session ends.
    for (const home of homes.splice(0))
      rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  },
};
