import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, openApp } from "./helpers";

// Relative dates (« il y a 2 semaines ») are computed from now: freeze it.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-01T10:00:00Z"));
});

async function choose(page: Page, mode: string, theme: string) {
  await openApp(page, { path: "/settings/preferences" });
  await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: mode }).click();
  await page.getByRole("group", { name: "Thème" }).getByRole("button", { name: theme, exact: true }).click();
}

test.describe("screens look like they did", () => {
  for (const [mode, theme, slug] of [
    ["Sombre", "Magicien Sombre", "dark-magician-dark"],
    ["Clair", "Magicien Sombre", "dark-magician-light"],
    ["Sombre", "Dragon Blanc aux Yeux Bleus", "blue-eyes-dark"],
    ["Clair", "Dragon Blanc aux Yeux Bleus", "blue-eyes-light"],
  ] as const) {
    test(`collection and Database, ${slug}`, async ({ page }) => {
      await choose(page, mode, theme);
      await page.getByRole("link", { name: /Ma collection/ }).click();
      await expect(page.getByText("20 résultats")).toBeVisible();
      await expect(page).toHaveScreenshot(`collection-${slug}.png`);
      await expectAccessible(page, `collection ${slug}`);
      await page.getByRole("link", { name: /Database/ }).click();
      await expect(page.getByRole("main").getByText("24 cartes")).toBeVisible();
      await expect(page).toHaveScreenshot(`database-${slug}.png`);
      await expectAccessible(page, `database ${slug}`);
    });
  }

  for (const [mode, slug] of [
    ["Sombre", "dark"],
    ["Clair", "light"],
  ] as const) {
    test(`estimated value over time, ${slug}`, async ({ page }) => {
      await choose(page, mode, "Magicien Sombre");
      await page.getByRole("link", { name: /Ma collection/ }).click();
      await page.getByRole("button", { name: "Évolution de la valeur estimée" }).click();
      const dialog = page.getByRole("dialog", { name: "Évolution de la valeur estimée" });
      const chart = dialog.getByRole("img", { name: /^Valeur estimée :/ });
      await chart.focus();
      await chart.press("ArrowLeft");
      await expect(page).toHaveScreenshot(`value-history-${slug}.png`);
      await expectAccessible(page, `value history ${slug}`);
    });
  }

  test("collection by set", async ({ page }) => {
    await openApp(page);
    await page.getByRole("radio", { name: "Par set" }).click();
    await expect(page.getByRole("list", { name: "Sets de la collection" })).toBeVisible();
    await expect(page).toHaveScreenshot("collection-by-set.png");
  });

  test("galleries: collection with a selection, Database by set", async ({ page }) => {
    await openApp(page, { path: "/collection?view=gallery" });
    const grid = page.getByRole("list", { name: "Ma collection" });
    await grid.getByRole("listitem").nth(1).hover();
    await grid.getByRole("listitem").nth(1).getByRole("checkbox").check();
    await grid.getByRole("listitem").nth(2).hover();
    await expect(page).toHaveScreenshot("collection-gallery.png");
    await openApp(page, { path: "/database?view=gallery&set=LOB" });
    await expect(page.getByRole("list", { name: "Database" })).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot("database-gallery.png");
  });

  test("collection statistics", async ({ page }) => {
    await openApp(page);
    await page.getByRole("radio", { name: "Statistiques" }).click();
    await expect(page.getByRole("list", { name: "Rareté, en exemplaires" })).toBeVisible();
    await expect(page).toHaveScreenshot("collection-stats.png");
  });

  test("collection statistics as a ring and columns", async ({ page }) => {
    await openApp(page);
    await page.getByRole("radio", { name: "Statistiques" }).click();
    await page
      .getByRole("group", { name: "Graphique : Rareté" })
      .getByRole("button", { name: "Camembert" })
      .click();
    await page
      .getByRole("group", { name: "Graphique : Langue" })
      .getByRole("button", { name: "Histogramme" })
      .click();
    await expect(page.getByRole("list", { name: "Rareté, en exemplaires" })).toContainText("autres");
    await expect(page).toHaveScreenshot("collection-stats-charts.png");
  });

  test("card form", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    await expect(page.getByRole("dialog", { name: "Ajouter un exemplaire" })).toBeVisible();
    await expect(page).toHaveScreenshot("card-form.png");
  });

  test("settings, data tab", async ({ page }) => {
    await openApp(page, { path: "/settings/data" });
    await expect(page.getByRole("heading", { name: "Import de la Database" })).toBeVisible();
    await expect(page).toHaveScreenshot("settings-data.png");
  });

  test("settings, price import", async ({ page }) => {
    await openApp(page, { path: "/settings/data" });
    const prices = page.getByRole("region", { name: "Import des prix Cardmarket" });
    await prices.getByRole("button", { name: "Depuis des fichiers déjà téléchargés" }).click();
    await expect(prices.getByText("Déposez les trois fichiers ici")).toBeVisible();
    await expect(prices).toHaveScreenshot("settings-prices.png");
    await expectAccessible(page, "settings prices");
  });

  test("preferences, theme cards", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences" });
    await expect(page.getByRole("button", { name: "Écarlate", exact: true })).toBeVisible();
    await expect(page).toHaveScreenshot("settings-preferences.png");
  });

  test("theme editor, new theme, dark preview", async ({ page }) => {
    await openApp(page, { path: "/settings/themes/new" });
    await expect(page.getByRole("button", { name: "Sombre · 7/7" })).toBeVisible();
    await page.getByLabel("Nom du thème").blur();
    await expect(page).toHaveScreenshot("theme-editor-dark.png");
  });

  test("theme editor, « Écarlate », light preview with an adjustment", async ({ page }) => {
    await openApp(page, { path: "/settings/themes/0193a3c4-5d6e-7f80-9a1b-2c3d4e5f6a7b" });
    await page.getByRole("button", { name: "Clair · 7/7" }).click();
    await expect(page.getByText("Écart important", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Clair · 7/7" }).blur();
    await expect(page).toHaveScreenshot("theme-editor-light.png", { fullPage: true });
    await expectAccessible(page, "theme editor light");
  });

  test("component gallery", async ({ page }) => {
    await openApp(page, { path: "/__gallery" });
    await expect(page.getByRole("heading", { name: "Composants" })).toBeVisible();
    await expect(page.getByRole("main")).toHaveScreenshot("gallery.png");
    await expectAccessible(page, "gallery");
  });

  test("a narrower window, in French", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page);
    await expect(page.getByText("20 résultats")).toBeVisible();
    await expect(page).toHaveScreenshot("collection-1280.png");
  });
});
