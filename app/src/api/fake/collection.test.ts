/**
 * The simulated collection follows the core's visible rules (crates/ygo-core collection tests):
 * if it drifted, screens would be tested against behaviour the application does not have.
 */
import type { UpsertCard_Deserialize as UpsertCard } from "@/bindings";
import { CoreError } from "@/api/core";
import { createFakeCore } from "@/api/fake";

const card = (passcode: number, name: string, extra: Partial<UpsertCard> = {}): UpsertCard => ({
  passcode,
  name,
  language: "EN",
  quantity: 1,
  set: "lob",
  rarity: "ULTRA_RARE",
  firstEdition: false,
  condition: "NM",
  priceCents: 250,
  ...extra,
});

const empty = () => createFakeCore({ scenario: "empty-collection" });
const query = { page: 0, pageSize: 50 };

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return (error as CoreError).code;
  }
  return "no error";
};

describe("simulated collection", () => {
  it("merges an owned printing, keeps its price, and undoes step by step", async () => {
    const core = empty();
    const first = await core.addCard(card(1, "A"));
    const second = await core.addCard(card(1, "A", { quantity: 2, priceCents: 999 }));
    expect(second).toEqual({ id: first.id, merged: true, quantity: 3 });
    expect((await core.searchCollection(query)).items[0]).toMatchObject({ set: "LOB", priceCents: 250 });

    await core.undo();
    expect((await core.searchCollection(query)).items[0]?.quantity).toBe(1);
    await core.undo();
    expect((await core.searchCollection(query)).totalCount).toBe(0);
    expect(await codeOf(core.undo())).toBe("NOTHING_TO_UNDO");
    await core.redo();
    await core.redo();
    expect((await core.searchCollection(query)).items[0]).toMatchObject({ id: first.id, quantity: 3 });
  });

  it("refuses an edit onto another row's printing, and a stale version", async () => {
    const core = empty();
    const a = await core.addCard(card(1, "A"));
    const b = await core.addCard(card(1, "A", { condition: "EX" }));
    await expect(core.updateCard(b.id, 1, card(1, "A"))).rejects.toMatchObject({
      code: "CONFLICT_PRINTING",
      fields: [{ path: "existingId", value: a.id }],
    });
    const updated = await core.updateCard(b.id, 1, card(1, "A", { condition: "EX", comment: "mine" }));
    expect(updated.version).toBe(2);
    expect(await codeOf(core.updateCard(b.id, 1, card(1, "A", { condition: "EX" })))).toBe("STALE_VERSION");
    expect((await core.getHistory(1)).changes[0]).toMatchObject({ kind: "UPDATE", fields: ["comment"] });
  });

  it("bulk edits keep, set or clear, and report missing ids", async () => {
    const core = empty();
    const a = await core.addCard(card(1, "A", { comment: "old", archetype: "Dark" }));
    const outcome = await core.bulkUpdateCards({
      ids: [a.id, "gone"],
      comment: { op: "clear" },
      archetype: { op: "keep" },
      priceCents: { op: "set", value: 100 },
    });
    expect(outcome).toEqual({ affected: 1, missing: ["gone"] });
    expect((await core.searchCollection(query)).items[0]).toMatchObject({
      comment: null,
      archetype: "Dark",
      priceCents: 100,
    });
  });

  it("searches by passcode, by word prefixes, with filters, sort and totals", async () => {
    const core = empty();
    await core.addCards([
      card(46986414, "Dark Magician", { quantity: 2, priceCents: 100 }),
      card(38033121, "Dark Magician Girl", { firstEdition: true, priceCents: 50 }),
      card(70781052, "Élan du Magicien", { language: "FR" }),
    ]);
    const names = async (extra: object) =>
      (await core.searchCollection({ ...query, ...extra })).items.map((c) => c.name);

    expect(await names({ q: "46986414" })).toEqual(["Dark Magician"]);
    expect(await names({ q: "dark m" })).toEqual(["Dark Magician", "Dark Magician Girl"]);
    expect(await names({ q: "elan" })).toEqual(["Élan du Magicien"]);
    expect(await names({ q: "d" })).toEqual([]);
    expect(await names({ filters: { firstEdition: true } })).toEqual(["Dark Magician Girl"]);
    expect(await names({ sort: [{ field: "PRICE", direction: "desc" }] })).toEqual([
      "Élan du Magicien",
      "Dark Magician",
      "Dark Magician Girl",
    ]);
    const page = await core.searchCollection({ ...query, pageSize: 1 });
    expect(page).toMatchObject({
      totalCount: 3,
      totalPages: 3,
      totalCards: 4,
      declaredValueCents: 200 + 50 + 250,
    });
  });

  it("revert touches only its change; rewind undoes it and everything after", async () => {
    const core = empty();
    await core.addCard(card(1, "A"));
    await core.addCard(card(2, "B"));
    await core.addCard(card(3, "C"));
    const b = (await core.getHistory(10)).changes[1];
    if (!b) throw new Error("expected three changes");
    const names = async () => (await core.searchCollection(query)).items.map((c) => c.name);

    await core.revertChange(b.id);
    expect(await names()).toEqual(["A", "C"]);
    await core.undo();
    await core.rewindTo(b.id);
    expect(await names()).toEqual(["A"]);
    expect((await core.getHistory(10)).canRedo).toBe(true);
  });

  it("refuses a revert onto a printing another row now holds, and writes nothing", async () => {
    const core = empty();
    const a = await core.addCard(card(1, "A"));
    await core.updateCard(a.id, 1, card(1, "A", { condition: "LP" }));
    const edit = (await core.getHistory(10)).changes[0];
    if (!edit) throw new Error("expected the edit");
    await core.addCard(card(1, "A"));

    expect(await codeOf(core.revertChange(edit.id))).toBe("CONFLICT_PRINTING");
    const conditions = (await core.searchCollection(query)).items.map((c) => c.condition).sort();
    expect(conditions).toEqual(["LP", "NM"]);
    expect((await core.getHistory(10)).changes).toHaveLength(3);
  });

  it("round-trips a CSV through its simulated files", async () => {
    const files = new Map<string, string>();
    const core = createFakeCore({ scenario: "empty-collection", files });
    await core.addCard(card(1, "A", { quantity: 2 }));
    await core.exportCollectionCsv("C:/out/collection.csv");
    const imported = await core.importCollectionCsv("C:/out/collection.csv", "merge");
    expect(imported).toMatchObject({ rows: 1, copies: 2 });
    expect((await core.getCollectionSummary()).totalCards).toBe(4);
    expect((await core.getHistory(1)).changes[0]).toMatchObject({ kind: "IMPORT", source: "collection.csv" });
  });

  it("round-trips the settings file, replacing preferences, themes and saved filters", async () => {
    const files = new Map<string, string>();
    const core = createFakeCore({ files });
    await core.saveFilter({ scope: "COLLECTION", name: "Ultras", state: '{"q":"x"}' });
    await core.updateSettings({ mode: "light", backupDir: "Z:/ailleurs" });
    await core.updateSettings({ statsCharts: { rarity: "pie", set: "columns" } });
    expect(await core.exportSettings("C:/out/s.json")).toEqual({ themes: 1, savedFilters: 1 });
    expect(files.get("C:/out/s.json")).toContain('"rarity": "pie"');

    await core.updateSettings({ mode: "dark", statsCharts: {} });
    await core.saveFilter({ scope: "COLLECTION", name: "Autre", state: "{}" });
    const imported = await core.importSettings("C:/out/s.json");
    expect(imported).toMatchObject({ themes: 1, savedFilters: 1, backupDirMissing: "Z:/ailleurs" });
    expect(imported.settings).toMatchObject({ mode: "light", backupDir: null });
    expect(imported.settings.statsCharts).toEqual({
      rarity: "pie",
      language: "bars",
      condition: "bars",
      set: "columns",
      archetype: "bars",
    });
    expect((await core.listSavedFilters("COLLECTION")).map((f) => f.name)).toEqual(["Ultras"]);

    files.set("C:/out/other.json", '{"a":1}');
    expect(await codeOf(core.importSettings("C:/out/other.json"))).toBe("SETTINGS_FILE_INVALID");
  });

  it("fails every write in the save-error scenario, and nothing in the collection changes", async () => {
    const core = createFakeCore({ scenario: "save-error" });
    const before = await core.getCollectionSummary();
    expect(await codeOf(core.addCard(card(1, "A")))).toBe("INTERNAL");
    expect(await core.getCollectionSummary()).toEqual(before);
  });

  it("narrows by the search assistant's request as the core reads it (D26)", async () => {
    const core = createFakeCore();
    const asked = async (ask: string) =>
      (await core.searchCollection({ ...query, ask })).items.map((r) => r.name);
    expect(await asked("dragon lumière niveau 8")).toEqual([
      "Blue-Eyes White Dragon",
      "Dragon Blanc aux Yeux Bleus",
    ]);
    expect(await asked("ultra rare LOB")).toEqual([
      "Blue-Eyes White Dragon",
      "Dark Magician",
      "Monster Reborn",
      "Red-Eyes Black Dragon",
    ]);
    expect(await asked("doubles en français")).toEqual(["Dragon Blanc aux Yeux Bleus", "Magicien Sombre"]);
    // A word of the vocabulary in a name: still found, and first.
    expect(await asked("Monster Reborn GD")).toEqual(["Monster Reborn"]);
    expect((await asked("Cyber Dragon"))[0]).toBe("Cyber Dragon");
    const nothing = await core.searchCollection({ ...query, ask: "> 5" });
    expect(nothing.totalCount).toBe(0);
    expect(nothing.reading?.unread).toEqual(["> 5"]);
    expect((await core.searchCollection(query)).reading).toBeNull();
    // The statistics follow the request too.
    expect((await core.getCollectionBreakdown(null, "doubles", {})).total.copies).toBe(18);
  });
});
