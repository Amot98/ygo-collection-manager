// Sets the one version of ygo: the workspace Cargo.toml and
// app/package.json (+ its lock file). tauri.conf.json has none; Tauri reads the crate's.
//
//   node scripts/set-version.mjs 1.0.1

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const version = process.argv[2];
if (!/^[1-9]\d*\.\d+\.\d+$/.test(version ?? "")) {
  console.error("usage: node scripts/set-version.mjs <major.minor.patch>, major >= 1");
  process.exit(1);
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const cargoPath = resolve(root, "Cargo.toml");
const cargo = readFileSync(cargoPath, "utf8");
const updated = cargo.replace(/(\[workspace\.package\][^[]*?\nversion\s*=\s*")[^"]+(")/, `$1${version}$2`);
if (updated === cargo && !cargo.includes(`version = "${version}"`)) throw new Error("no [workspace.package] version in Cargo.toml");
writeFileSync(cargoPath, updated);

for (const file of ["app/package.json", "app/package-lock.json"]) {
  const path = resolve(root, file);
  const json = JSON.parse(readFileSync(path, "utf8"));
  json.version = version;
  if (json.packages?.[""]) json.packages[""].version = version;
  writeFileSync(path, JSON.stringify(json, null, 2) + "\n");
}
console.log(`version: ${version} (Cargo.lock follows at the next cargo build)`);
