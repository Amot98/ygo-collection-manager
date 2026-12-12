/** The simulated Database follows the core's visible rules (crates/ygo-core Database tests). */
import type { ImportJob_Serialize as ImportJob } from "@/bindings";
import { createFakeCore } from "@/api/fake";

const page = { page: 0, pageSize: 50 };

const finished = (core: ReturnType<typeof createFakeCore>, id: string) =>
  new Promise<ImportJob>((resolve) => {
    void core.onImportJobUpdated((job) => {
      if (job.id === id && job.status !== "RUNNING") resolve(job);
    });
  });

describe("simulated database", () => {
  it("reads a « photo » by its file name, as the OCR would read the card", async () => {
    const core = createFakeCore();
    const byCode = await core.recognizeCardPhoto("C:\\photos\\LOB-EN005 1st.jpg", "fr");
    expect(byCode.firstEdition).toBe(true);
    expect(byCode.cards).toEqual([
      {
        passcode: 46986414,
        name: "Magicien Sombre",
        foundBy: "CODE",
        language: "EN",
        set: "LOB",
        number: "005",
      },
    ]);
    const byPasscode = await core.recognizeCardPhoto("photo-46986414.jpg", "en");
    expect(byPasscode.cards[0]).toMatchObject({ name: "Dark Magician", foundBy: "PASSCODE", set: null });
    expect((await core.recognizeCardPhoto("ticket.jpg", "fr")).cards).toEqual([]);
    await expect(core.recognizeCardPhoto("illisible.jpg", "fr")).rejects.toMatchObject({
      code: "PHOTO_UNREADABLE",
    });
  });

  it("searches French and English names, exact names and passcodes", async () => {
    const core = createFakeCore();
    const names = async (q: string, lang: "fr" | "en" = "fr") =>
      (await core.searchDatabase({ ...page, q, lang })).items.map((i) => i.card.name);
    expect(await names("magicien")).toEqual(["Magicien Sombre", "Magicienne des Ténèbres"]);
    expect(await names("dark mag")).toEqual(["Magicien Sombre", "Magicienne des Ténèbres"]);
    expect(await names('"dark magician"', "en")).toEqual(["Dark Magician"]);
    expect(await names("89631139", "en")).toEqual(["Blue-Eyes White Dragon"]);
    expect(await names("k")).toEqual([]);
    expect(await names('"Blue" OR "Dark Magician"', "en")).toEqual(
      expect.arrayContaining(["Blue-Eyes White Dragon", "Dark Magician"]),
    );
    expect(await names("dark -girl", "en")).not.toContain("Dark Magician Girl");
  });

  it("lists a set's printings with their rarities and the copies owned in that set", async () => {
    const core = createFakeCore({ scenario: "empty-collection" });
    await core.addCard({
      passcode: 46986414,
      name: "Dark Magician",
      language: "EN",
      quantity: 2,
      set: "SDY",
      rarity: "COMMON",
      firstEdition: false,
      condition: "NM",
      priceCents: 10,
    });
    const sdy = await core.searchDatabase({ ...page, lang: "en", filters: { set: "sdy" } });
    expect(sdy.items.map((i) => [i.card.name, i.printing?.number, i.owned])).toEqual([
      ["Dark Magician", "006", 2],
      ["Kuriboh", "016", 0],
    ]);
    expect(sdy.items[0]?.printing?.rarities).toEqual(["ULTRA_RARE", "COMMON"]);
    const owned = await core.searchDatabase({
      ...page,
      lang: "en",
      filters: { set: "LOB", ownership: "owned" },
    });
    expect(owned.totalCount).toBe(0);
    await expect(
      core.searchDatabase({ ...page, lang: "en", filters: { rarity: ["RARE"] } }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("shows a card with its printings, newest set first, and what is owned", async () => {
    const core = createFakeCore();
    const detail = await core.getCard(46986414, "fr");
    expect(detail.card.name).toBe("Magicien Sombre");
    expect(detail.printings.map((p) => p.set)).toEqual(["SDY", "SDY", "LOB"]);
    expect(detail.ownership.totalQuantity).toBe(4);
  });

  it("runs an import through every stage, reporting progress as events", async () => {
    const core = createFakeCore({ scenario: "first-launch", importStep: 1 });
    expect((await core.getDatabaseStatus()).cards).toBe(0);
    const updates: string[] = [];
    await core.onImportJobUpdated((job) =>
      updates.push(job.stages.find((s) => s.status === "RUNNING")?.stage ?? job.status),
    );
    const job = await core.startDatabaseImport({
      scope: "DATABASE",
      setCode: null,
      passcode: null,
      force: false,
    });
    await expect(
      core.startDatabaseImport({ scope: "BANLIST", setCode: null, passcode: null, force: false }),
    ).rejects.toMatchObject({ code: "IMPORT_RUNNING" });
    const done = await finished(core, job.id);
    expect(done.status).toBe("COMPLETED");
    expect(new Set(updates.filter((u) => u !== "RUNNING"))).toEqual(
      new Set(["SETS", "CARDS", "TRANSLATIONS", "IMAGES", "COMPLETED"]),
    );
    expect((await core.getDatabaseStatus()).cards).toBeGreaterThan(0);
  });

  it("stops an import on request, and fails one in the failing scenario", async () => {
    const core = createFakeCore({ importStep: 5 });
    const job = await core.startDatabaseImport({
      scope: "SET",
      setCode: "lob",
      passcode: null,
      force: false,
    });
    const ended = finished(core, job.id);
    await core.cancelImport(job.id);
    expect((await ended).status).toBe("CANCELLED");

    const failing = createFakeCore({ scenario: "import-failing", importStep: 1 });
    const broken = await failing.startDatabaseImport({
      scope: "DATABASE",
      setCode: null,
      passcode: null,
      force: false,
    });
    const result = await finished(failing, broken.id);
    expect(result).toMatchObject({ status: "FAILED", error: expect.stringContaining("Translation") });
    expect(result.stages.map((s) => s.status)).toEqual(["COMPLETED", "COMPLETED", "FAILED", "SKIPPED"]);
  });

  it("narrows by the search assistant's request as the core reads it (D26)", async () => {
    const core = createFakeCore();
    const asked = async (ask: string, lang: "en" | "fr" = "en") =>
      (await core.searchDatabase({ ...page, lang, ask })).items.map((i) => i.card.name);
    expect(await asked("dragon lumière niveau 8", "fr")).toEqual(["Dragon Blanc aux Yeux Bleus"]);
    expect(await asked("magie rapide")).toEqual(["Mystical Space Typhoon", "Scapegoat"]);
    // A word of the vocabulary in a name: still found, and first.
    expect((await asked("Monster Reborn"))[0]).toBe("Monster Reborn");
    expect((await asked("Cyber Dragon"))[0]).toBe("Cyber Dragon");
    // A set the request names lists its printings, unless the set filter is chosen.
    const lob = await core.searchDatabase({ ...page, lang: "en", ask: "LOB" });
    expect(lob.items.length).toBeGreaterThan(0);
    expect(lob.items.every((i) => i.printing?.set === "LOB")).toBe(true);
    const sdy = await core.searchDatabase({ ...page, lang: "en", ask: "LOB", filters: { set: "SDY" } });
    expect(sdy.items.every((i) => i.printing?.set === "SDY")).toBe(true);
    // What the Database has no data for is said, neither applied nor required in the name.
    const nm = await core.searchDatabase({ ...page, lang: "en", ask: "dark magician NM" });
    expect(nm.items.map((i) => i.card.name)).toEqual(["Dark Magician", "Dark Magician Girl"]);
    expect(nm.reading?.elsewhere.map((p) => p.text)).toEqual(["NM"]);
    expect((await core.searchDatabase({ ...page, lang: "en" })).reading).toBeNull();
  });
});
