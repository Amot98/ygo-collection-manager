/**
 * The simulated core reads the assistant's requests as the core does: the core's own table of
 * cases (crates/ygo-core/src/search_reading/cases.json, also run by `cargo test`) and its
 * letter-by-letter check that no card name is lost.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FilterScope } from "@/bindings";
import { FILLER_WORDS, readSearch } from "@/api/fake/searchReading";

type Case = {
  text: string;
  space?: FilterScope;
  sets?: string[];
  parts: { text: string; filter: unknown; onlyFilter?: boolean }[];
  name?: string | null;
  together?: boolean;
  elsewhere?: string[];
  unread?: string[];
};

const CASES: Case[] = JSON.parse(
  readFileSync(join(__dirname, "../../../../crates/ygo-core/src/search_reading/cases.json"), "utf8"),
) as Case[];

const read = (text: string, space: FilterScope, sets: string[] = []) =>
  readSearch(text, space, (code) => sets.includes(code));

describe("search assistant reading", () => {
  it.each(CASES.map((c) => [`${c.text} (${c.space ?? "COLLECTION"})`, c] as const))("%s", (_, c) => {
    const got = read(c.text, c.space ?? "COLLECTION", c.sets);
    expect(got.parts.map((p) => ({ text: p.text, filter: p.filter, onlyFilter: p.onlyFilter }))).toEqual(
      c.parts.map((p) => ({ text: p.text, filter: p.filter, onlyFilter: p.onlyFilter ?? false })),
    );
    if (c.name !== undefined) expect(got.name).toBe(c.name);
    if (c.together !== undefined) expect(got.together).toBe(c.together);
    expect(got.elsewhere.map((p) => p.text)).toEqual(c.elsewhere ?? []);
    expect(got.unread).toEqual(c.unread ?? []);
  });

  it("writes the same corrections as the core", () => {
    const dark = read("Dark Hole", "COLLECTION").parts[0];
    expect(dark?.asName).toBe('"Dark" Hole');
    expect(dark?.without).toBe("Hole");
    expect(read("dragon", "DATABASE").parts[0]?.asName).toBeNull();
    expect(read("dragon-cyber", "COLLECTION").parts[0]?.asName).toBe('"dragon" cyber');
    const group = read("lumière OR ténèbres dragon", "COLLECTION").parts[0];
    expect(group?.text).toBe("lumière OR ténèbres");
    expect(group?.without).toBe("dragon");
  });

  it("never loses a card name while it is typed", () => {
    const words = (text: string) =>
      text
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
    const lost: string[] = [];
    for (const name of [
      "Dark Hole",
      "Monster Reborn",
      "Pot de Cupidité",
      "Toon World",
      "Light and Darkness Dragon",
    ]) {
      for (const space of ["COLLECTION", "DATABASE"] as const) {
        for (let end = 1; end <= name.length; end++) {
          const text = name.slice(0, end);
          const got = read(text, space);
          const searched = new Set(
            [
              got.name ?? "",
              ...[...got.parts, ...got.elsewhere].filter((p) => !p.onlyFilter).map((p) => p.text),
            ].flatMap(words),
          );
          const missing = words(text).filter(
            (w) => [...w].length >= 2 && !searched.has(w) && !FILLER_WORDS.has(w),
          );
          if (got.parts.some((p) => p.onlyFilter) || got.unread.length || missing.length)
            lost.push(`${text} (${space})`);
        }
      }
    }
    expect(lost).toEqual([]);
  });
});
