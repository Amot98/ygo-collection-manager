import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import en from "@/i18n/en";
import fr from "@/i18n/fr";
import type { ErrorCode } from "@/bindings";

const keys = (node: object, prefix = ""): string[] =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === "string" ? [`${prefix}${key}`] : keys(value as object, `${prefix}${key}.`),
  );

describe("interface strings", () => {
  it("has exactly the same keys in French and English", () => {
    expect(keys(en).sort()).toEqual(keys(fr).sort());
  });

  it("has no empty string", () => {
    for (const messages of [fr, en]) {
      for (const key of keys(messages)) {
        const value = key
          .split(".")
          .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], messages);
        expect(value, key).not.toBe("");
      }
    }
  });

  it("translates every error code the core can return", () => {
    // Exhaustive by construction: adding a code in Rust breaks this object until it is worded.
    const all: Record<ErrorCode, true> = {
      VALIDATION: true,
      NOT_FOUND: true,
      CONFLICT_PRINTING: true,
      STALE_VERSION: true,
      NOTHING_TO_UNDO: true,
      NOTHING_TO_REDO: true,
      IMPORT_RUNNING: true,
      IMPORT_NOT_CANCELLABLE: true,
      CSV_EMPTY: true,
      CSV_MISSING_COLUMNS: true,
      CSV_INVALID_ROWS: true,
      CSV_ENCODING: true,
      PRICE_FILE_WRONG_KIND: true,
      PRICE_FILE_UNREADABLE: true,
      SETTINGS_FILE_INVALID: true,
      CORRECTIONS_FILE_INVALID: true,
      UPSTREAM_UNAVAILABLE: true,
      UPSTREAM_NOT_FOUND: true,
      FILE_IO: true,
      DATABASE_TOO_NEW: true,
      UPDATE_FAILED: true,
      PHOTO_UNREADABLE: true,
      OCR_UNAVAILABLE: true,
      DECK_SHEET_UNKNOWN: true,
      INTERNAL: true,
    };
    expect(Object.keys(fr.errors).sort()).toEqual(Object.keys(all).sort());
  });

  it("labels every counter an import stage can report", () => {
    // The core names its counters in `job.count(stage, "name", …)` / `job.tally(…)`; the job card
    // shows them through `data.counts`, so a new one must be worded before it reaches the screen.
    const root = join(__dirname, "../../../crates/ygo-core/src");
    const sources = (readdirSync(root, { recursive: true }) as string[])
      .filter((file) => file.endsWith(".rs"))
      .map((file) => readFileSync(join(root, file), "utf8"))
      .join("\n");
    const names = new Set(
      [...sources.matchAll(/\.(?:count|tally)\(\s*ImportStage::\w+,\s*"(\w+)"/g)].map((m) => m[1] ?? ""),
    );
    expect(names.size).toBeGreaterThan(10);
    for (const name of names) {
      expect(fr.data.counts, name).toHaveProperty(`${name}_other`);
      expect(en.data.counts, name).toHaveProperty(`${name}_other`);
    }
  });
});
