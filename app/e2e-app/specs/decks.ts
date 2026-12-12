import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { invoke } from "../ipc.ts";

/**
 * Decks through the real core: the Genesys import, a deck saved and summarised (migration V5),
 * the structural refusal, then the Decks space showing it, and its tournament deck sheet.
 */
type Job = { id: string; status: string; error: string | null };

async function runImport(scope: string): Promise<Job> {
  const started = await invoke<Job>("start_database_import", {
    request: { scope, setCode: null, passcode: null, force: false },
  });
  let job = started;
  await browser.waitUntil(
    async () => {
      job = (await invoke<Job[]>("list_import_jobs", { kind: null })).find((j) => j.id === started.id) ?? job;
      return !["PENDING", "RUNNING"].includes(job.status);
    },
    { timeout: 30_000, interval: 200 },
  );
  return job;
}

const DARK_MAGICIAN = 46986414;
const BLUE_EYES = 89631139;

describe("decks through the real core", () => {
  it("imports the Database and the Genesys point list", async () => {
    expect((await runImport("DATABASE")).status).toBe("COMPLETED");
    const genesys = await runImport("GENESYS");
    expect(genesys.error).toBeNull();
    expect(genesys.status).toBe("COMPLETED");
    expect(await invoke("get_database_status")).toMatchObject({ genesysCards: 0 });
  });

  it("saves a deck, summarises it, and refuses a card the Database lacks", async () => {
    const deck = await invoke<{ id: string; main: number[] }>("create_deck", {
      deck: { name: "Magiciens", main: [DARK_MAGICIAN, DARK_MAGICIAN, BLUE_EYES], extra: [], side: [] },
    });
    expect(deck.main).toEqual([DARK_MAGICIAN, DARK_MAGICIAN, BLUE_EYES]);
    const [summary] =
      await invoke<{ name: string; issues: { kind: string }[]; genesysPoints: number | null }[]>(
        "list_decks",
      );
    expect(summary).toMatchObject({ name: "Magiciens", genesysPoints: 0 });
    expect(summary?.issues.map((i) => i.kind)).toEqual(["mainTooSmall"]);
    const cards = await invoke<{ card: { name: string } }[]>("get_deck_cards", {
      passcodes: [DARK_MAGICIAN],
      lang: "fr",
    });
    expect(cards.map((c) => c.card.name)).toEqual(["Magicien Sombre"]);
    await expect(
      invoke("create_deck", { deck: { name: "Inconnue", main: [12345678], extra: [], side: [] } }),
    ).rejects.toThrow(/VALIDATION/);
  });

  it("shows the deck in the Decks space and opens it", async () => {
    await $("button=Plus tard").click();
    await $("a*=Decks").click();
    await $("a=Magiciens").click();
    await expect($("h1=Magiciens")).toBeDisplayed();
    await expect($("section[aria-label='Main deck']")).toBeDisplayed();
  });

  it("fills the tournament deck sheet from the deck: downloaded once, kept, written in French", async () => {
    // The dialog, up to the native save dialog WebDriver cannot answer.
    await $("button=Exporter").click();
    await $("button[role='radio']*=Feuille de tournoi").click();
    await expect($("label=COSSY ID")).toBeDisplayed();
    await expect($("button=Créer le PDF")).toBeDisplayed();
    await browser.keys("Escape");

    // The command the button sends once a path is chosen.
    const file = join(mkdtempSync(join(tmpdir(), "ygo-app-sheet-")), "magiciens.pdf");
    const sheet = {
      language: "fr",
      player: { firstName: "Yugi", lastName: "Muto", playerId: "0123456789", country: "France" },
      main: [DARK_MAGICIAN, DARK_MAGICIAN, BLUE_EYES],
      extra: [],
      side: [],
    };
    await invoke("write_deck_sheet", { sheet, path: file });
    const pdf = readFileSync(file).toString("latin1");
    expect(pdf.startsWith("%PDF")).toBe(true);
    const hex = (text: string) => `<${Buffer.from(text, "latin1").toString("hex").toUpperCase()}> Tj`;
    expect(pdf).toContain(hex("Magicien Sombre"));
    expect(pdf).toContain(hex("Blue-Eyes White Dragon"));
    expect(pdf).toContain(hex("Yugi"));

    const { dataDir } = await invoke<{ dataDir: string }>("get_app_info");
    expect(existsSync(join(dataDir, "sheets", "YGO_Constructed_Decklist_FR.pdf"))).toBe(true);

    await expect(
      invoke("write_deck_sheet", {
        sheet: { ...sheet, player: { ...sheet.player, playerId: "12AB" } },
        path: file,
      }),
    ).rejects.toThrow(/VALIDATION/);
    await expect(
      invoke("write_deck_sheet", { sheet: { ...sheet, language: "en" }, path: file }),
    ).rejects.toThrow(/UPSTREAM_UNAVAILABLE/);
  });
});
