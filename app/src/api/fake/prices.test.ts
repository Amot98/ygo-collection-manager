/** The simulated prices follow the core's visible rules (crates/ygo-core prices tests). */
import type { ImportJob_Serialize as ImportJob } from "@/bindings";
import { createFakeCore } from "@/api/fake";

describe("simulated prices", () => {
  it("values the collection at market where priced and shows each row's market price", async () => {
    const core = createFakeCore();
    const summary = await core.getCollectionSummary();
    expect(summary.pricesUpdatedAt).not.toBeNull();
    expect(summary.pricedRows).toBeGreaterThan(0);
    expect(summary.estimatedValueCents).not.toBe(summary.declaredValueCents);
    const page = await core.searchCollection({ page: 0, pageSize: 50 });
    const priced = page.items.find((row) => row.market?.trendCents != null);
    expect(priced).toBeDefined();
    expect(page.estimatedValueCents).toBe(summary.estimatedValueCents);
  });

  it("lists a card's printings with history and picks base or cheapest prices", async () => {
    const core = createFakeCore();
    const prices = await core.getCardPrices(46986414);
    // LOB twice: the original and a reprint, two Cardmarket expansions.
    expect(prices.map((p) => p.setCode)).toEqual(["SDY", "LOB", "LOB"]);
    expect(prices[0]?.history).toHaveLength(3);
    const [inLob] = await core.getBestPrices([46986414], "lob");
    expect(inLob?.setCode).toBe("LOB");
    const [cheapest] = await core.getBestPrices([46986414], null);
    expect(cheapest?.trendCents).toBe(Math.min(...prices.map((p) => p.trendCents ?? Infinity)));
    const page = await core.searchDatabase({ q: "46986414", lang: "en", page: 0, pageSize: 1 });
    expect(page.items[0]?.price?.trendCents).toBe(cheapest?.trendCents);
  });

  it("recognises the three files and refuses one in the wrong slot", async () => {
    const core = createFakeCore({ importStep: 1 });
    expect((await core.inspectPriceFile("C:/dl/products_nonsingles_3.json")).kind).toBe("NON_SINGLES");
    await expect(core.inspectPriceFile("C:/dl/notes.txt")).rejects.toMatchObject({
      code: "PRICE_FILE_UNREADABLE",
    });
    await expect(
      core.importPrices({
        priceGuidePath: "price_guide.json",
        singlesPath: "products_nonsingles.json",
        nonSinglesPath: "products_singles.json",
      }),
    ).rejects.toMatchObject({
      code: "PRICE_FILE_WRONG_KIND",
      fields: [{ path: "singles", value: "NON_SINGLES" }],
    });

    const job = await core.importPrices({
      priceGuidePath: "price_guide.json",
      singlesPath: "products_singles.json",
      nonSinglesPath: "products_nonsingles.json",
    });
    expect(job.stages.map((s) => s.stage)).toEqual(["EXPANSIONS", "PRODUCTS", "PRICES"]);
    const done = await new Promise<ImportJob>((resolve) => {
      void core.onImportJobUpdated(
        (update) => update.id === job.id && update.status !== "RUNNING" && resolve(update),
      );
    });
    expect(done.status).toBe("COMPLETED");
    expect((await core.getCardPrices(46986414))[0]?.history).toHaveLength(4);
  });

  it("downloads the three files, imports them, and can be stopped until the prices are written", async () => {
    const core = createFakeCore({ importStep: 1 });
    const finished = (id: string) =>
      new Promise<ImportJob>((resolve) => {
        void core.onImportJobUpdated(
          (update) => update.id === id && update.status !== "RUNNING" && resolve(update),
        );
      });

    const stopped = await core.downloadPrices();
    expect(stopped.stages.map((s) => s.stage)).toEqual(["DOWNLOAD", "EXPANSIONS", "PRODUCTS", "PRICES"]);
    const cancelled = finished(stopped.id);
    await core.cancelImport(stopped.id);
    expect((await cancelled).status).toBe("CANCELLED");

    const before = (await core.getCollectionSummary()).pricesUpdatedAt;
    const job = await core.downloadPrices();
    await expect(core.downloadPrices()).rejects.toMatchObject({ code: "IMPORT_RUNNING" });
    const done = await finished(job.id);
    expect(done.status).toBe("COMPLETED");
    expect(done.stages[0]?.counts).toEqual({ files: 3 });
    expect((await core.getCollectionSummary()).pricesUpdatedAt).not.toBe(before);
  });
});
