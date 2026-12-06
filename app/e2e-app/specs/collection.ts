import { browser, expect } from "@wdio/globals";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The collection commands through the real IPC and database, invoked the way the front's CoreApi
 * does: by name, over IPC. The screens on top of them are driven in screens.ts.
 */
async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const outcome = (await browser.execute(
    async (name: string, payload: Record<string, unknown>) => {
      type Internals = { invoke: (c: string, a: unknown) => Promise<unknown> };
      const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
      try {
        return { ok: true, value: await internals.invoke(name, payload) };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? `${error.name}: ${error.message}` : JSON.stringify(error),
        };
      }
    },
    command,
    args,
  )) as { ok: boolean; value?: T; error?: unknown };
  if (!outcome.ok) throw new Error(`${command} refused: ${String(outcome.error)}`);
  return outcome.value as T;
}

const card = {
  passcode: 46986414,
  name: "Dark Magician",
  language: "EN",
  quantity: 1,
  set: "LOB",
  rarity: "ULTRA_RARE",
  firstEdition: false,
  condition: "NM",
  archetype: null,
  priceCents: 250,
  comment: "smoke test",
};
type Summary = { totalCards: number; declaredValueCents: number };

describe("the collection through the real core", () => {
  it("adds a card, merges the same printing, then undoes both", async () => {
    const first = await invoke<{ id: string; merged: boolean }>("add_card", { card });
    const second = await invoke<{ id: string; merged: boolean; quantity: number }>("add_card", { card });
    expect(second).toEqual({ id: first.id, merged: true, quantity: 2 });
    expect((await invoke<Summary>("get_collection_summary")).totalCards).toBe(2);

    await invoke("undo");
    await invoke("undo");
    expect((await invoke<Summary>("get_collection_summary")).totalCards).toBe(0);
    await invoke("redo");
    expect((await invoke<Summary>("get_collection_summary")).totalCards).toBe(1);
  });

  it("exports the collection as CSV and imports it back", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "ygo-app-csv-")), "collection.csv");
    expect(await invoke<{ rows: number }>("export_collection_csv", { path: file })).toEqual({ rows: 1 });
    const imported = await invoke<{ rows: number; copies: number }>("import_collection_csv", {
      path: file,
      mode: "merge",
    });
    expect(imported).toMatchObject({ rows: 1, copies: 1 });
    const summary = await invoke<Summary>("get_collection_summary");
    expect(summary).toMatchObject({ totalCards: 2, declaredValueCents: 500 });
  });

  it("reports a refusal as a typed error", async () => {
    await expect(invoke("search_collection", { query: { page: 0, pageSize: 1000 } })).rejects.toThrow(
      /VALIDATION/,
    );
  });
});
