// Verifies the whole automatic update (D8) on this Windows session, end to end:
//   1. builds a signed 1.0.0 whose update endpoint is a local server (the only difference from a
//      release build), and a signed 1.0.1 built exactly like a release;
//   2. installs the 1.0.0 per user, silently, and checks Apps & Features;
//   3. serves latest.json + the 1.0.1 installer locally, starts the installed 1.0.0 through
//      tauri-driver on a temporary data folder, puts a card in its collection, checks it sees
//      1.0.1, and clicks « Mettre à jour » in the banner;
//   4. waits for the installer to replace the application and restart it, then checks the
//      installed version, the registry entry, that the new version runs, and that the data folder
//      still holds the card;
//   5. uninstalls, and checks the data folder is still there.
//
//   node scripts/verify-update.mjs
//   (needs the signing key in ~/.tauri/ygo-updater.key and scripts/setup-app-tests.ps1 done;
//    it replaces any installed ygo, and leaves none installed)

import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const { remote } = await import(pathToFileURL(join(root, "app/node_modules/webdriverio/build/index.js")).href);
const key = process.env.YGO_UPDATER_KEY ?? join(homedir(), ".tauri", "ygo-updater.key");
const nativeDriver = join(process.env.LOCALAPPDATA ?? "", "ygo-dev", "msedgedriver.exe");
const cli = join(root, "target/debug/ygo-cli.exe");
const PORT = 18090;
const work = mkdtempSync(join(tmpdir(), "ygo-update-"));
const data = join(work, "data");
let failures = 0;

function check(name, ok, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (script) => execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" }).trim();
const installed = () =>
  JSON.parse(
    ps(
      "$e = Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.DisplayName -eq 'ygo' } | Select-Object -First 1 DisplayVersion, InstallLocation, UninstallString; if ($e) { $e | ConvertTo-Json } else { 'null' }",
    ) || "null",
  );
const fileVersion = (exe) => ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`);
const ygoProcesses = () => ps("@(Get-Process ygo -ErrorAction SilentlyContinue | ForEach-Object { $_.Path }) -join ';'").split(";").filter(Boolean);

function build(version, config, into) {
  const configFile = join(work, `tauri-${version}.json`);
  writeFileSync(configFile, JSON.stringify({ version, ...config }));
  execFileSync("npx", ["tauri", "build", "--config", configFile], {
    cwd: root,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY: readFileSync(key, "utf8"), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "" },
  });
  const installer = join(root, `target/release/bundle/nsis/ygo_${version}_x64-setup.exe`);
  mkdirSync(into, { recursive: true });
  copyFileSync(installer, join(into, basename(installer)));
  copyFileSync(`${installer}.sig`, join(into, `${basename(installer)}.sig`));
  return join(into, basename(installer));
}

function uninstall() {
  const entry = installed();
  if (!entry) return;
  const exe = entry.UninstallString.replace(/^"|"$/g, "");
  execFileSync(exe, ["/S"]);
  for (let i = 0; i < 60 && installed(); i++) execFileSync("powershell", ["-NoProfile", "-Command", "Start-Sleep -Milliseconds 500"]);
}

let server;
let driver;
try {
  for (const [what, path] of [["signing key", key], ["msedgedriver", nativeDriver], ["ygo-cli (cargo build -p ygo-cli)", cli]]) {
    if (!existsSync(path)) throw new Error(`missing ${what}: ${path}`);
  }
  if (ygoProcesses().length) throw new Error("close ygo first");

  // 1. The two builds.
  const local = `http://127.0.0.1:${PORT}`;
  const old = build("1.0.0", { plugins: { updater: { endpoints: [`${local}/latest.json`], dangerousInsecureTransportProtocol: true } } }, join(work, "a"));
  const next = build("1.0.1", {}, join(work, "b"));

  // 2. Install 1.0.0 per user.
  uninstall();
  execFileSync(old, ["/S"]);
  let entry = installed();
  check("1.0.0 installed per user, no administrator", entry?.DisplayVersion === "1.0.0", JSON.stringify(entry));
  const exe = join(entry.InstallLocation.replace(/^"|"$/g, ""), "ygo.exe");
  check("installed under %LOCALAPPDATA%", exe.toLowerCase().startsWith(process.env.LOCALAPPDATA.toLowerCase()), exe);
  check("installed executable is 1.0.0", fileVersion(exe).startsWith("1.0.0"), fileVersion(exe));

  // 3. The update server, and the installed 1.0.0 driven through its window.
  const manifest = {
    version: "1.0.1",
    notes: "Mise à jour de test",
    pub_date: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    platforms: { "windows-x86_64": { signature: readFileSync(`${next}.sig`, "utf8").trim(), url: `${local}/${basename(next)}` } },
  };
  server = createServer((request, response) => {
    if (request.url === "/latest.json") return response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(manifest));
    if (request.url === `/${basename(next)}`) return response.writeHead(200, { "Content-Type": "application/octet-stream" }).end(readFileSync(next));
    response.writeHead(404).end();
  });
  await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

  mkdirSync(data);
  driver = spawn("tauri-driver", ["--native-driver", nativeDriver], { env: { ...process.env, YGO_HOME: data }, stdio: "ignore" });
  await sleep(1500);
  const browser = await remote({
    hostname: "127.0.0.1",
    port: 4444,
    logLevel: "error",
    capabilities: { "tauri:options": { application: exe }, browserName: "wry", "wdio:enforceWebDriverClassic": true },
  });
  const invoke = (command, args = {}) =>
    browser.execute(
      (name, payload) => window.__TAURI_INTERNALS__.invoke(name, payload),
      command,
      args,
    );
  await invoke("add_card", {
    card: { passcode: 46986414, name: "Dark Magician", language: "EN", quantity: 3, set: "LOB", rarity: "ULTRA_RARE", firstEdition: true, condition: "NM", archetype: null, priceCents: 4890, comment: "avant la mise à jour" },
  });
  const found = await invoke("check_update");
  check("1.0.0 finds 1.0.1 in the manifest", found?.version === "1.0.1" && found?.currentVersion === "1.0.0", JSON.stringify(found));

  // The welcome opens on a fresh folder; its « Plus tard », not the banner's.
  await (await browser.$("[role=dialog][data-state=open]").$("button=Plus tard")).click();
  const button = await browser.$("button=Mettre à jour");
  await button.waitForDisplayed({ timeout: 10_000 });
  check("the banner offers 1.0.1", await (await browser.$("//*[contains(text(), 'ygo 1.0.1 est disponible')]")).isDisplayed());
  await button.click();

  // 4. The installer closes 1.0.0, installs 1.0.1 in place and starts it again.
  let version = "";
  for (let i = 0; i < 120; i++) {
    await sleep(1000);
    try {
      version = fileVersion(exe);
    } catch {
      version = "";
    }
    if (version.startsWith("1.0.1") && ygoProcesses().some((p) => p.toLowerCase() === exe.toLowerCase())) break;
  }
  check("installed executable is now 1.0.1", version.startsWith("1.0.1"), version);
  entry = installed();
  check("Apps & Features says 1.0.1", entry?.DisplayVersion === "1.0.1", JSON.stringify(entry));
  check("1.0.1 was restarted by the installer", ygoProcesses().some((p) => p.toLowerCase() === exe.toLowerCase()));
  await browser.deleteSession().catch(() => undefined);
  ps("Get-Process ygo -ErrorAction SilentlyContinue | Stop-Process -Force");
  await sleep(1000);

  const summary = JSON.parse(execFileSync(cli, ["summary"], { env: { ...process.env, YGO_HOME: data }, encoding: "utf8" }));
  check("the data folder kept the collection across the update", summary.totalCards === 3, JSON.stringify(summary));

  // 5. Uninstall leaves the data alone.
  uninstall();
  check("uninstalled", installed() === null && !existsSync(exe));
  check("the data folder survives uninstalling", existsSync(join(data, "ygo.sqlite")));
} finally {
  driver?.kill();
  server?.close();
  try {
    ps("Get-Process ygo -ErrorAction SilentlyContinue | Stop-Process -Force");
  } catch {
    /* none */
  }
  try {
    uninstall();
  } catch (error) {
    console.log(`could not uninstall: ${error.message}`);
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}

console.log(failures ? `\n${failures} failed` : "\nupdate verified: install, update to a higher version, uninstall");
process.exit(failures ? 1 : 0);
