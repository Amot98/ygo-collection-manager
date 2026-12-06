import { $, browser, expect } from "@wdio/globals";
import { invoke } from "../ipc.ts";
import { APP_VERSION } from "../version.ts";

describe("ygo, the real application", () => {
  it("starts on a fresh data folder: welcome, then the collection", async () => {
    await expect($("h2=Bienvenue dans ygo")).toBeDisplayed();
    await $("button=Plus tard").click();
    await expect($("a*=Ma collection")).toBeDisplayed();
    await expect($("aside")).toHaveText(expect.stringContaining(`v${APP_VERSION}`));
  });

  it("stores a preference in the core and keeps it across a reload", async () => {
    await $("a=Paramètres").click();
    await $("button=Clair").click();
    await expect($("html")).toHaveAttribute("data-mode", "light");

    await browser.refresh();
    await expect($("a*=Ma collection")).toBeDisplayed();
    await expect($("html")).toHaveAttribute("data-mode", "light");
    // The welcome was seen: it does not come back.
    await expect($("h2=Bienvenue dans ygo")).not.toBeDisplayed();
  });

  it("keeps a custom theme, derived from its four colours, active across a reload", async () => {
    const theme = await invoke<{ id: string }>("create_theme", {
      theme: {
        name: "Forêt",
        seeds: { primary: "#1F6F43", secondary: "#3156A3", accent: "#D9A93A", neutral: "#1B2A20" },
      },
    });
    await invoke("update_settings", { patch: { theme: theme.id } });

    await browser.refresh();
    await expect($("a*=Ma collection")).toBeDisplayed();
    await expect($("html")).toHaveAttribute("data-theme", theme.id);
    const primary = await browser.execute(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--ygo-primary").trim(),
    );
    expect(primary).toBe("#1F6F43");
  });
});
