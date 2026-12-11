import { describe, expect, it } from "vitest";
import type { ImportJob_Serialize as ImportJob } from "@/bindings";
import { createFakeCore, type FakeCore } from "@/api/fake";

const completed = (core: FakeCore, id: string) =>
  new Promise<ImportJob>((resolve) => {
    void core.onImportJobUpdated(
      (update) => update.id === id && update.status === "COMPLETED" && resolve(update),
    );
  });

describe("simulated alerts", () => {
  it("lists the collection's cards a price update moved by at least the threshold", async () => {
    const core = createFakeCore({ importStep: 1 });
    // The sample snapshots rise 8 % each: under the 10 % threshold.
    expect((await core.getPriceMoves("fr")).moves).toEqual([]);
    const job = await core.downloadPrices();
    await completed(core, job.id);
    const moves = await core.getPriceMoves("fr");
    expect(moves.percent).toBe(10);
    expect(moves.moves.length).toBeGreaterThan(0);
    expect(moves.moves.every((m) => m.currentCents < m.previousCents)).toBe(true);

    await expect(core.updateSettings({ priceAlertPercent: 0 })).rejects.toMatchObject({
      fields: [{ path: "priceAlertPercent", code: "min" }],
    });
    await core.updateSettings({ priceAlertPercent: 50 });
    expect((await core.getPriceMoves("fr")).moves).toEqual([]);
  });

  it("names the decks a banlist update made illegal, once", async () => {
    const core = createFakeCore({ importStep: 1 });
    const request = { scope: "BANLIST", setCode: null, passcode: null, force: false } as const;
    const first = await core.startDatabaseImport(request);
    const done = await completed(core, first.id);
    // Every sample deck plays three Ash Blossom, which the simulated update limits.
    expect(done.affectedDecks.map((d) => d.name)).toEqual([
      "Brouillon sans titre",
      "Magicien Sombre — Héritage",
      "Yeux Bleus classique",
    ]);
    expect(done.affectedDecks[1]?.issues).toEqual([
      { kind: "tooManyCopies", passcode: 14558127, count: 3, max: 1 },
    ]);
    const again = await core.startDatabaseImport(request);
    expect((await completed(core, again.id)).affectedDecks).toEqual([]);
  });
});
