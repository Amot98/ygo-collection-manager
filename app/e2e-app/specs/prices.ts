import { browser, expect } from "@wdio/globals";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The price import through the real application: catalogue from the upstream stand-in, then a
 * tiny Cardmarket export written here, then the market value of an owned card.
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

type Job = { id: string; status: string; error: string | null };

async function finished(id: string): Promise<Job> {
  let job: Job | undefined;
  await browser.waitUntil(
    async () => {
      job = (await invoke<Job[]>("list_import_jobs", { kind: null })).find((j) => j.id === id);
      return job !== undefined && !["PENDING", "RUNNING"].includes(job.status);
    },
    { timeout: 30_000, interval: 200 },
  );
  return job as Job;
}

function exportFiles() {
  const dir = mkdtempSync(join(tmpdir(), "ygo-app-prices-"));
  const write = (name: string, body: unknown) => {
    const path = join(dir, name);
    writeFileSync(path, JSON.stringify(body));
    return path;
  };
  return {
    priceGuidePath: write("price_guide.json", {
      createdAt: "2026-10-31T01:12:09+0100",
      priceGuides: [{ idProduct: 100, idCategory: 5, trend: 48.9, avg30: 45.0 }],
    }),
    singlesPath: write("products_singles.json", {
      products: [{ idProduct: 100, name: "Dark Magician", idCategory: 5, idExpansion: 1 }],
    }),
    nonSinglesPath: write("products_nonsingles.json", {
      products: [
        { idProduct: 900, name: "Legend of Blue Eyes White Dragon Booster", idCategory: 6, idExpansion: 1 },
      ],
    }),
  };
}

describe("prices through the real core", () => {
  it("imports a Cardmarket export and values the collection at market", async () => {
    const catalogue = await invoke<Job>("start_catalogue_import", {
      request: { scope: "CATALOGUE", setCode: null, passcode: null, force: false },
    });
    expect((await finished(catalogue.id)).status).toBe("COMPLETED");

    const files = exportFiles();
    expect(await invoke("inspect_price_file", { path: files.singlesPath })).toMatchObject({
      kind: "SINGLES",
    });
    await expect(
      invoke("import_prices", { request: { ...files, singlesPath: files.nonSinglesPath } }),
    ).rejects.toThrow(/PRICE_FILE_WRONG_KIND/);

    const job = await invoke<Job>("import_prices", { request: files });
    expect((await finished(job.id)).status).toBe("COMPLETED");

    await invoke("add_card", {
      card: {
        passcode: 46986414,
        name: "Dark Magician",
        language: "EN",
        quantity: 2,
        set: "LOB",
        rarity: "ULTRA_RARE",
        firstEdition: false,
        condition: "NM",
        priceCents: 1000,
      },
    });
    expect(await invoke("get_collection_summary")).toMatchObject({
      declaredValueCents: 2000,
      estimatedValueCents: 9780,
      pricedRows: 1,
    });
  });
});
