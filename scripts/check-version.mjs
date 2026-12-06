// One version for the whole application: the workspace Cargo.toml is the source; tauri.conf.json
// has no version of its own (Tauri reads the crate's), and app/package.json must match.
// Major >= 1 and plain major.minor.patch, as Windows installers require.

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cargo = readFileSync(resolve(root, "Cargo.toml"), "utf8");
const version = cargo.match(/\[workspace\.package\][^[]*?\nversion\s*=\s*"([^"]+)"/)?.[1];
const app = JSON.parse(readFileSync(resolve(root, "app/package.json"), "utf8")).version;
const tauri = JSON.parse(readFileSync(resolve(root, "src-tauri/tauri.conf.json"), "utf8"));

const problems = [];
if (!version) problems.push("Cargo.toml has no [workspace.package] version");
else if (!/^[1-9]\d*\.\d+\.\d+$/.test(version)) problems.push(`version ${version} is not major.minor.patch with major >= 1`);
if (app !== version) problems.push(`app/package.json is ${app}, Cargo.toml is ${version}`);
// Each release has its notes in both languages, shown in Paramètres › Nouveautés and used for the
// GitHub release.
for (const language of ["fr", "en"]) {
  const notes = `app/release-notes/${language}/${version}.md`;
  const path = resolve(root, notes);
  if (version && (!existsSync(path) || !readFileSync(path, "utf8").trim()))
    problems.push(`${notes} is missing or empty: write this version's release notes`);
}
if ("version" in tauri) problems.push("src-tauri/tauri.conf.json must not set a version (it follows Cargo.toml)");

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`version: ${version}`);
