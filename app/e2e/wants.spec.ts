import { expect, test } from "@playwright/test";
import { expectAccessible, openApp } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-07T10:00:00Z"));
});

test.describe("Liste de souhaits", () => {
  test("lists the wants with their target, their price and the market", async ({ page }) => {
    await openApp(page, { path: "/collection" });
    await page.getByRole("link", { name: /^Liste de souhaits/ }).click();
    await expect(page.getByRole("heading", { name: "Liste de souhaits", level: 1 })).toBeVisible();
    const ash = page.getByRole("row").filter({ hasText: "Cendres de Fleur et Joyeux Printemps" });
    await expect(ash).toContainText("Toute impression");
    await expect(ash).toContainText("×3");
    await expect(ash).toContainText(/40,00\s€/);
    await expect(ash).toContainText("Pas encore atteint");
    const magician = page.getByRole("row").filter({ hasText: "Magicien Sombre" });
    await expect(magician).toContainText("LOB");
    await expect(magician).toContainText("Ultra Rare");
    await expect(magician).toContainText("Pas de maximum");
    await expectAccessible(page, "wishlist");
    await page.screenshot({ path: "test-results/wants.png", fullPage: true });
  });

  test("a want added from the Database, changed, deleted and restored", async ({ page }) => {
    await openApp(page, { path: "/database" });
    await page.getByRole("button", { name: "Mettre Pot de Cupidité dans ma liste de souhaits" }).click();
    const dialog = page.getByRole("dialog", { name: "Ajouter un souhait" });
    await expect(dialog.getByRole("combobox", { name: "Carte" })).toHaveValue("Pot de Cupidité");
    await dialog.getByLabel("Quantité").fill("2");
    await dialog.getByLabel("Prix maximum (€)").fill("1,50");
    await expectAccessible(page, "want form");
    await dialog.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Ajoutée à votre liste de souhaits")).toBeVisible();

    // The same card again: the quantity rises instead of a second line.
    await page.getByRole("button", { name: "Mettre Pot de Cupidité dans ma liste de souhaits" }).click();
    await dialog.getByLabel("Quantité").fill("3");
    await dialog.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(page.getByText("Déjà dans votre liste : quantité portée à 3")).toBeVisible();

    await page.getByRole("link", { name: /^Liste de souhaits/ }).click();
    const pot = page.getByRole("row").filter({ hasText: "Pot de Cupidité" });
    await expect(pot).toHaveCount(1);
    await expect(pot).toContainText("×3");
    await expect(pot).toContainText(/1,50\s€/);

    await pot.getByRole("button", { name: "Modifier Pot de Cupidité" }).click();
    const edit = page.getByRole("dialog", { name: "Modifier le souhait" });
    await edit.getByLabel("Prix maximum (€)").fill("");
    await edit.getByRole("button", { name: "Enregistrer" }).click();
    await expect(edit).toBeHidden();
    await expect(pot).toContainText("Pas de maximum");

    await pot.getByRole("button", { name: "Retirer Pot de Cupidité de la liste" }).click();
    await expect(pot).toHaveCount(0);
    await page
      .getByRole("region", { name: /Notifications/ })
      .getByRole("button", { name: "Annuler" })
      .click();
    await expect(page.getByRole("row").filter({ hasText: "Pot de Cupidité" })).toContainText("×3");
  });

  test("a change onto a target another want has is said under the set", async ({ page }) => {
    await openApp(page, { path: "/wants" });
    await page.getByRole("button", { name: "Modifier Magicien Sombre" }).click();
    const edit = page.getByRole("dialog", { name: "Modifier le souhait" });
    await page.getByRole("button", { name: "Ajouter un souhait" }).first().isVisible();
    await edit.getByRole("combobox", { name: "Rareté" }).click();
    await page.getByRole("option", { name: "Toute rareté" }).click();
    await edit.getByRole("button", { name: "Enregistrer" }).click();
    await expect(edit).toBeHidden();
    // Now « LOB, toute rareté »: add the same target from the form.
    await page.getByRole("main").getByRole("button", { name: "Ajouter un souhait" }).click();
    const add = page.getByRole("dialog", { name: "Ajouter un souhait" });
    await add.getByRole("combobox", { name: "Carte" }).fill("Magicien Sombre");
    await page
      .getByRole("option", { name: /^Magicien Sombre/ })
      .first()
      .click();
    await add.getByRole("combobox", { name: "Set" }).fill("SDY");
    await add.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(add).toBeHidden();
    await page
      .getByRole("row")
      .filter({ hasText: "SDY" })
      .getByRole("button", { name: /^Modifier/ })
      .click();
    const again = page.getByRole("dialog", { name: "Modifier le souhait" });
    await again.getByRole("combobox", { name: "Set" }).fill("LOB");
    await again.getByRole("button", { name: "Enregistrer" }).click();
    await expect(again.getByText(/déjà dans votre liste avec la même impression/)).toBeVisible();
  });

  test("several wants selected, edited together, then removed and restored", async ({ page }) => {
    await openApp(page, { path: "/wants" });
    const ash = page.getByRole("row").filter({ hasText: "Cendres de Fleur et Joyeux Printemps" });
    const magician = page.getByRole("row").filter({ hasText: "Magicien Sombre" });
    await page.getByRole("checkbox", { name: "Sélectionner Cendres de Fleur et Joyeux Printemps" }).check();
    await page.getByRole("checkbox", { name: "Sélectionner Magicien Sombre" }).check();
    const bar = page.getByRole("region", { name: "2 souhaits sélectionnés" });
    await expect(bar).toContainText("4 cartes voulues");
    await expectAccessible(page, "wishlist selection");

    await bar.getByRole("button", { name: "Modifier en masse" }).click();
    const edit = page.getByRole("dialog", { name: "Modifier 2 souhaits" });
    await edit.getByRole("textbox", { name: "Quantité" }).fill("2");
    await edit.getByRole("textbox", { name: "Prix maximum (€)" }).fill("12,50");
    await expectAccessible(page, "wishlist bulk edit");
    await edit.getByRole("button", { name: "Appliquer à 2 souhaits" }).click();
    await expect(edit).toBeHidden();
    await expect(page.getByText("2 souhaits modifiés")).toBeVisible();
    await expect(ash).toContainText("×2");
    await expect(ash).toContainText(/12,50\s€/);
    await expect(magician).toContainText(/12,50\s€/);

    await bar.getByRole("button", { name: "Retirer" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Retirer 2 souhaits de la liste ?" });
    await confirm.getByRole("button", { name: "Retirer" }).click();
    await expect(page.getByText("2 souhaits retirés de votre liste")).toBeVisible();
    await expect(bar).toBeHidden();
    await expect(magician).toHaveCount(0);
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "2 souhaits retirés de votre liste" })
      .getByRole("button", { name: "Annuler" })
      .click();
    await expect(page.getByText("2 souhaits rétablis")).toBeVisible();
    await expect(magician).toContainText(/12,50\s€/);
  });

  test("copies the list in Cardmarket's Wants format", async ({ page, context, browserName }) => {
    // WebKit lets no test read the clipboard: the text itself is checked on Chromium (WebView2).
    test.skip(browserName === "webkit", "no clipboard permission in WebKit tests");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openApp(page, { path: "/wants" });
    await page.getByRole("button", { name: "Copier pour Cardmarket" }).click();
    await expect(page.getByText("Liste copiée pour Cardmarket")).toBeVisible();
    await expect(
      page.getByText(/La rareté et le prix maximum ne font pas partie de ce format/),
    ).toBeVisible();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text.replace(/\r\n/g, "\n")).toBe(
      ["3x Ash Blossom & Joyous Spring", "1x Dark Magician (Legend of Blue Eyes White Dragon)"].join("\n"),
    );
  });

  test("the missing cards of a deck go to the wishlist in one click", async ({ page }) => {
    await openApp(page, { path: "/decks/0193a3c4-0000-7000-8000-00000000d001?check=ownership" });
    const toWants = page.getByRole("button", { name: "Ajouter les manquantes à ma liste de souhaits" });
    await toWants.click();
    await expect(page.getByText(/cartes manquantes ajoutées à votre liste de souhaits/)).toBeVisible();
    // A second click changes nothing: every card is already wanted, at the deck's quantity.
    await toWants.click();
    await expect(page.getByText(/y étaient déjà/)).toBeVisible();
    await page.getByRole("button", { name: "Voir la liste" }).first().click();
    await expect(page.getByRole("heading", { name: "Liste de souhaits", level: 1 })).toBeVisible();
    const added = await page.getByRole("row").count();
    expect(added).toBeGreaterThan(3);
    await expect(
      page.getByRole("row").filter({ hasText: "Cendres de Fleur et Joyeux Printemps" }),
    ).toHaveCount(1);
  });

  test("a price update that brings a want under its maximum says so", async ({ page }) => {
    await openApp(page, { path: "/settings/data" });
    await page.getByRole("button", { name: "Télécharger et importer les prix" }).click();
    await expect(
      page.getByText("1 carte de votre liste de souhaits est passée sous votre seuil"),
    ).toBeVisible({
      timeout: 15_000,
    });
    // The same update moved cards of the collection: one toast says both, one button each.
    await expect(page.getByText(/cartes de votre collection ont bougé/)).toBeVisible();
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Variations", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Souhaits" }).click();
    const ash = page.getByRole("row").filter({ hasText: "Cendres de Fleur et Joyeux Printemps" });
    await expect(ash).toContainText("Passée sous votre seuil");
    await expect(page.getByRole("link", { name: /^Liste de souhaits/ })).toContainText("1 sous votre seuil");
    await page.getByRole("radio", { name: "Sous mon seuil" }).click();
    await expect(page.getByRole("row").filter({ hasText: "Magicien Sombre" })).toHaveCount(0);
    await expectAccessible(page, "wishlist after a price drop");
  });

  test("an empty wishlist", async ({ page }) => {
    await openApp(page, { path: "/wants", scenario: "empty-collection" });
    await expect(page.getByRole("heading", { name: "Votre liste de souhaits est vide" })).toBeVisible();
    await expectAccessible(page, "empty wishlist");
  });
});
