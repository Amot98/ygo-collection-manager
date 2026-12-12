import { expect, test, type Page } from "@playwright/test";
import { answerFileDialog, expectAccessible, openApp } from "./helpers";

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
      await page.getByRole("link", { name: /^Collection \d/ }).click();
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
    test(`search assistant, ${slug}`, async ({ page }) => {
      await choose(page, mode, "Magicien Sombre");
      await page.getByRole("link", { name: /^Collection \d/ }).click();
      await page.getByRole("button", { name: "Assistant", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Assistant de recherche" });
      await dialog.getByLabel("Votre demande").fill("dragon lumière niveau 8");
      await expect(page).toHaveScreenshot(`assistant-dialog-${slug}.png`);
      await expectAccessible(page, `assistant dialog ${slug}`);
      await dialog.getByLabel("Votre demande").press("Enter");
      await expect(page.getByText("2 résultats")).toBeVisible();
      await expect(page).toHaveScreenshot(`assistant-reading-${slug}.png`);
      await expectAccessible(page, `assistant reading ${slug}`);
      // In the Database, what does not apply there is said and handed to the collection.
      await page.getByRole("link", { name: /Database/ }).click();
      await page.getByRole("button", { name: "Assistant", exact: true }).click();
      const database = page.getByRole("dialog", { name: "Assistant de recherche" });
      await database.getByLabel("Votre demande").fill("ultra rare LOB NM");
      await database.getByLabel("Votre demande").press("Enter");
      await expect(page.getByText("ne s'applique pas ici", { exact: false })).toBeVisible();
      await expect(page).toHaveScreenshot(`assistant-database-${slug}.png`);
      await expectAccessible(page, `assistant database ${slug}`);
    });

    test(`recent searches, ${slug}`, async ({ page }) => {
      await choose(page, mode, "Magicien Sombre");
      await page.getByRole("link", { name: /^Collection \d/ }).click();
      const search = page.getByRole("searchbox");
      for (const query of ["dark magician", '"yeux bleus" dragon', "Despia OR Marqué"]) {
        await search.fill(query);
        await search.press("Enter");
      }
      await page.getByRole("search").getByRole("button", { name: "Effacer la recherche" }).click();
      await expect(page.getByRole("region", { name: "Recherches récentes" })).toBeVisible();
      await expect(page).toHaveScreenshot(`search-history-${slug}.png`);
    });
  }

  for (const [mode, slug] of [
    ["Sombre", "dark"],
    ["Clair", "light"],
  ] as const) {
    test(`estimated value over time, ${slug}`, async ({ page }) => {
      await choose(page, mode, "Magicien Sombre");
      await page.getByRole("link", { name: /^Collection \d/ }).click();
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

  test("card form filled from a photo", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
    answerFileDialog(page, "photo-46986414.jpg");
    await sheet.getByRole("button", { name: "Depuis une photo" }).click();
    await expect(sheet.getByText("Reconnue sur la photo : Magicien Sombre")).toBeVisible();
    await expect(page).toHaveScreenshot("card-form-photo.png");
  });

  test("photos to check", async ({ page }) => {
    await openApp(page, { scenario: "scan-inbox" });
    await page.getByRole("button", { name: "3 photos à valider" }).click();
    await expect(page.getByRole("dialog", { name: "Photos à valider" })).toBeVisible();
    await expect(page).toHaveScreenshot("scan-inbox.png");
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

  // The deck builder's reference screens (docs/DESIGN.md › Decks).
  const DECK = "/decks/0193a3c4-0000-7000-8000-00000000d001";

  test("decks, home", async ({ page }) => {
    await openApp(page, { path: "/decks" });
    await expect(page.getByRole("heading", { name: "Mes decks", level: 1 })).toBeVisible();
    await expect(page).toHaveScreenshot("decks-home.png");
  });

  for (const [check, slug] of [
    [undefined, "deck-builder"],
    ["ownership", "deck-ownership"],
    ["genesys", "deck-genesys"],
  ] as const) {
    test(`decks, ${slug}`, async ({ page }) => {
      await openApp(page, { path: check ? `${DECK}?check=${check}` : DECK });
      await expect(page.getByRole("region", { name: "Main deck" }).getByRole("listitem")).toHaveCount(40);
      await expect(
        page.getByRole("complementary", { name: "Cartes à ajouter" }).getByText(/^\d+ cartes$/),
      ).toBeVisible();
      await expect(page).toHaveScreenshot(`${slug}.png`);
    });
  }

  test("decks, dragging onto a full zone", async ({ page }) => {
    await openApp(page, { path: DECK });
    const panel = page.getByRole("complementary", { name: "Cartes à ajouter" });
    const from = await panel.getByRole("button", { name: "Glisser Cyber Dragon" }).boundingBox();
    const to = await page.getByRole("region", { name: "Main deck" }).boundingBox();
    if (!from || !to) throw new Error("not on screen");
    await page.mouse.move(from.x + 7, from.y + 7);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y, { steps: 3 });
    await page.mouse.move(to.x + to.width / 2, to.y + 20, { steps: 12 });
    await expect(page.getByText("Dépôt impossible", { exact: true })).toBeVisible();
    await expect(page).toHaveScreenshot("deck-drag-refused.png");
    await page.mouse.up();
  });

  test("decks, import and validation", async ({ page }) => {
    await openApp(page, { path: "/decks/0193a3c4-0000-7000-8000-00000000d003" });
    await page.getByRole("button", { name: /problème/ }).click();
    await expect(page.getByRole("dialog", { name: "Problèmes du deck" })).toBeVisible();
    await expect(page).toHaveScreenshot("deck-validation.png");
    await page.keyboard.press("Escape");
    await page.getByRole("main").getByRole("button", { name: "Importer", exact: true }).click();
    const importing = page.getByRole("dialog", { name: "Importer un deck" });
    await importing.getByRole("radio", { name: "Liste texte" }).click();
    await importing
      .getByRole("textbox", { name: "Liste" })
      .fill("3 Magicien Sombre\nPot of Greed x1\nCarte inconnue\n\nExtra\n1 Stardust Dragon");
    await expect(importing.getByText("Main 4 · Extra 1 · Side 0")).toBeVisible();
    await expect(page).toHaveScreenshot("deck-import.png");
  });

  test("wishlist", async ({ page }) => {
    await openApp(page, { path: "/wants" });
    await expect(page.getByRole("row").filter({ hasText: "Magicien Sombre" })).toBeVisible();
    await expect(page).toHaveScreenshot("wants.png");
  });

  test("decks, a narrower window", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, { path: DECK });
    await expect(page.getByRole("region", { name: "Main deck" }).getByRole("listitem")).toHaveCount(40);
    // The deck's column and the window: the tiles wrap onto more lines instead.
    const overflow = await page.evaluate(() => {
      const main = document.querySelector("main");
      const column = main?.firstElementChild?.firstElementChild;
      return [document.documentElement, main, column].some((el) => el && el.scrollWidth > el.clientWidth + 1);
    });
    expect(overflow, "no horizontal scroll at 1280 px").toBe(false);
    await expect(page).toHaveScreenshot("deck-builder-1280.png");
  });

  test("a narrower window, in French", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page);
    await expect(page.getByText("20 résultats")).toBeVisible();
    await expect(page).toHaveScreenshot("collection-1280.png");
  });
});
