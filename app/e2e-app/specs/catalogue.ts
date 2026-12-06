import { browser, expect } from "@wdio/globals";

/**
 * The catalogue import through the real application, from the local upstream stand-in
 * (e2e-app/upstream.ts): job lifecycle, writes, search in French, artwork protocol.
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

type Job = { id: string; status: string; error: string | null; stages: { stage: string; status: string }[] };

describe("the catalogue through the real core", () => {
  it("imports the whole catalogue from upstream", async () => {
    const started = await invoke<Job>("start_catalogue_import", {
      request: { scope: "CATALOGUE", setCode: null, passcode: null, force: false },
    });
    let job = started;
    await browser.waitUntil(
      async () => {
        job =
          (await invoke<Job[]>("list_import_jobs", { kind: null })).find((j) => j.id === started.id) ?? job;
        return !["PENDING", "RUNNING"].includes(job.status);
      },
      { timeout: 30_000, interval: 200 },
    );
    expect(job.error).toBeNull();
    expect(job.status).toBe("COMPLETED");
    expect(job.stages.map((s) => s.status)).toEqual(["COMPLETED", "COMPLETED", "COMPLETED", "COMPLETED"]);
    expect(await invoke("get_catalogue_status")).toMatchObject({ sets: 1, cards: 2 });
  });

  it("finds a card by its French name", async () => {
    const page = await invoke<{ items: { card: { name: string } }[] }>("search_catalogue", {
      query: { q: "magicien", lang: "fr", page: 0, pageSize: 10 },
    });
    expect(page.items.map((i) => i.card.name)).toEqual(["Magicien Sombre"]);
  });

  it("shows artwork through its protocol, and fails cleanly for an unknown card", async () => {
    // Through <img>, as the screens load it: this also proves the CSP lets the protocol in.
    const loaded = await browser.execute(async () => {
      const base = navigator.userAgent.includes("Windows") ? "http://ygo.localhost" : "ygo://localhost";
      const load = (passcode: number) =>
        new Promise<number>((resolve) => {
          const image = new Image();
          image.onload = () => resolve(image.naturalWidth);
          image.onerror = () => resolve(-1);
          image.src = `${base}/${passcode}`;
        });
      return [await load(46986414), await load(1)];
    });
    expect(loaded).toEqual([1, -1]);
  });
});
