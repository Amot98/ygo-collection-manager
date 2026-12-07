import { $, browser, expect } from "@wdio/globals";
import { invoke } from "../ipc.ts";

/**
 * Decks through the real core: the Genesys import, a deck saved and summarised (migration V5),
 * the structural refusal, then the Decks space showing it.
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
    const [summary] = await invoke<{ name: string; issues: { kind: string }[]; genesysPoints: number | null }[]>(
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
});
