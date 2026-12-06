import { readFileSync } from "node:fs";

/** The application's version, as built: app/package.json follows the workspace Cargo.toml. */
export const APP_VERSION: string = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;
