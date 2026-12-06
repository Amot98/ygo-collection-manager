import { $, browser, expect } from "@wdio/globals";
import { APP_VERSION } from "../version.ts";
import { invoke } from "../ipc.ts";

/**
 * Closing the window while an import runs asks first. The upstream stand-in holds the card list
 * back so the import is still running when the close button is pressed.
 */
const slow = (ms: number) => fetch(`${process.env.YGO_UPSTREAM_BASE}/__slow?ms=${ms}`, { method: "POST" });

describe("the window on the real application", () => {
  before(async () => {
    await $("button=Plus tard").click();
  });

  after(async () => {
    await slow(0);
  });

  it("asks before closing during an import, and stays open when told to", async () => {
    await slow(6_000);
    await invoke("start_catalogue_import", {
      request: { scope: "CATALOGUE", setCode: null, passcode: null, force: false },
    });
    // The window's own close button, as the title bar sends it.
    await browser.execute(() => {
      type Internals = { invoke: (c: string, a: unknown) => Promise<unknown> };
      void (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__.invoke(
        "plugin:window|close",
        {
          label: "main",
        },
      );
    });
    const ask = $("h2=Un import est en cours");
    await expect(ask).toBeDisplayed();
    await $("button=Continuer l'import").click();
    await expect(ask).not.toBeDisplayed();
    // Still alive: the core answers.
    expect(await invoke<{ version: string }>("get_app_info")).toMatchObject({ version: APP_VERSION });
  });
});
