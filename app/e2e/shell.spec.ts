import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("shell", () => {
  test("opens on the collection, in French, dark Dark Magician", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /^Collection \d/ })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "darkMagician");
    await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  });

  test("preferences apply at once and the page stays accessible", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Paramètres" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Paramètres" })).toBeVisible();

    for (const mode of ["Sombre", "Clair"]) {
      await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: mode }).click();
      // Écarlate is the simulated core's custom theme: derived palettes are held to the same bar.
      for (const theme of ["Magicien Sombre", "Dragon Blanc aux Yeux Bleus", "Écarlate"]) {
        await page
          .getByRole("group", { name: "Thème" })
          .getByRole("button", { name: theme, exact: true })
          .click();
        const results = await new AxeBuilder({ page }).analyze();
        const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(serious, `${mode} / ${theme}: ${serious.map((v) => v.id).join(", ")}`).toEqual([]);
      }
    }
  });

  test("keyboard focus is always visible", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Paramètres" }).click();
    // WebKit, like Safari and the macOS WebView, skips links on Tab by default: tab until a
    // control holds the focus, whatever the engine.
    const focused = page.locator(":focus-visible");
    for (let i = 0; i < 15 && (await focused.count()) === 0; i++) await page.keyboard.press("Tab");
    await expect(focused).toHaveCount(1);
    expect(await focused.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  });

  test("an unreachable core is explained, with a retry", async ({ page }) => {
    await page.goto("/?scenario=core-unavailable");
    await expect(page.getByRole("alert")).toContainText("Impossible de joindre le cœur de ygo");
    await expect(page.getByRole("button", { name: "Réessayer" })).toBeEnabled();
  });
});
