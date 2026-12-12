import { expect, test } from "@playwright/test";
import { expectAccessible, openApp } from "./helpers";

test.describe("La Database", () => {
  test("searches the database in the card language", async ({ page }) => {
    await openApp(page, { path: "/database" });
    const count = page.getByRole("main").getByText(/^\d+ cartes?$/);
    await expect(count).toHaveText("24 cartes");
    await page.getByRole("searchbox").fill("magicien");
    await expect(page.getByRole("heading", { level: 3, name: "Magicien Sombre", exact: true })).toBeVisible();
    await expect(count).not.toHaveText("24 cartes");
    await expectAccessible(page, "database");
  });

  test("the assistant reads a request in the Database, and hands what does not apply to the collection", async ({
    page,
  }) => {
    await openApp(page, { path: "/database" });
    const count = page.getByRole("main").getByText(/^\d+ cartes?$/);
    await expect(count).toHaveText("24 cartes");
    const ask = async (request: string) => {
      const dialog = page.getByRole("dialog", { name: "Assistant de recherche" });
      await dialog.getByLabel("Votre demande").fill(request);
      await dialog.getByLabel("Votre demande").press("Enter");
      await expect(dialog).toBeHidden();
    };
    await page.getByRole("button", { name: "Assistant", exact: true }).click();
    await ask("magie rapide");
    const reading = page.getByRole("region", { name: "Demande à l'assistant" });
    await expect(reading.getByText("Type de carte : Magie")).toBeVisible();
    await expect(count).toHaveText("2 cartes");
    await expect(page.getByRole("searchbox")).toHaveValue("");
    await expectAccessible(page, "database assistant");

    // A set the request names lists its printings.
    await reading.getByRole("button", { name: "Modifier" }).click();
    await ask("ultra rare LOB");
    await expect(reading.getByText("Set : LOB")).toBeVisible();
    await expect(page.getByRole("article", { name: "Dragon Blanc aux Yeux Bleus" })).toContainText("LOB-001");

    // What the Database cannot tell is said, and the collection can tell it.
    await reading.getByRole("button", { name: "Modifier" }).click();
    await ask("dark magician NM");
    await expect(reading).toContainText("ne s'applique pas ici");
    await reading.getByRole("button", { name: "Chercher dans ma collection" }).click();
    const there = page.getByRole("region", { name: "Demande à l'assistant" });
    await expect(there).toContainText("Assistant : « dark magician NM »");
    await expect(there.getByText("État : Quasi neuve")).toBeVisible();
  });

  test("a quoted name in a card text searches the Database for it", async ({ page }) => {
    await openApp(page, { path: "/database?frame=%5B%22EFFECT%22%5D" });
    const quoted = page.getByRole("button", { name: "Rechercher « Dark Magician » dans la database" });
    await quoted.click();
    await expect(page.getByRole("searchbox")).toHaveValue("Dark Magician");
    await expect(page.getByRole("button", { name: /^Retirer le filtre Type de carte/ })).toBeHidden();
    await expect(page.getByRole("heading", { level: 3, name: "Magicien Sombre", exact: true })).toBeVisible();
  });

  test("monster filters appear with a monster frame, and go with it", async ({ page }) => {
    await openApp(page, { path: "/database" });
    const frames = page.getByRole("toolbar", { name: "Type de carte" });
    await expect(page.getByRole("toolbar", { name: "Attribut" })).toBeHidden();
    await frames.getByRole("button", { name: "Normal" }).click();
    const attributes = page.getByRole("toolbar", { name: "Attribut" });
    await attributes.getByRole("button", { name: "Ténèbres" }).click();
    await expect(page.getByRole("button", { name: /^Retirer le filtre Attribut/ })).toBeVisible();
    await frames.getByRole("button", { name: "Normal" }).click();
    await expect(attributes).toBeHidden();
    await expect(page.getByRole("button", { name: /^Retirer le filtre Attribut/ })).toBeHidden();
  });

  test("possession and rarity appear once a set is chosen, and go with it", async ({ page }) => {
    await openApp(page, { path: "/database" });
    const possession = page.getByRole("radiogroup", { name: "Possession" });
    await expect(possession).toBeHidden();
    await page.getByRole("button", { name: /^Set : Tous les sets/ }).click();
    await page.getByRole("option", { name: /^LOB/ }).click();
    await expect(possession).toBeVisible();
    await possession.getByRole("radio", { name: "Manquantes" }).click();
    await page.getByRole("button", { name: /^Set : LOB/ }).click();
    await page.getByRole("option", { name: /^LOB/ }).click();
    await expect(possession).toBeHidden();
    await expect(page.getByRole("button", { name: /^Retirer le filtre Possession/ })).toBeHidden();
  });

  test("« Ajouter » opens the form on that card", async ({ page }) => {
    // Opened already filtered: typing first raced the debounced search re-rendering the list.
    await openApp(page, { path: "/database?q=magicien sombre" });
    const card = page.getByRole("article", { name: "Magicien Sombre" });
    await card.getByRole("button", { name: "Ajouter" }).click();
    const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
    await expect(sheet.getByLabel("Nom de la carte")).toHaveValue("Magicien Sombre");
  });

  test("a rarity given to a Cardmarket product is offered in the form, with its price", async ({ page }) => {
    await openApp(page, { path: "/database?q=magicien sombre" });
    const card = page.getByRole("article", { name: "Magicien Sombre" });
    await card.getByRole("button", { name: "Prix par impression" }).click();
    // Neither YGOPRODeck nor Cardmarket knows Overframe: the user says which product it is (the
    // second, not the base printing a copy takes by default).
    await card.getByRole("button", { name: "Choisir la rareté de ce produit LOB" }).nth(1).click();
    await page.getByRole("menuitem", { name: /^Overframe Ultra Rare/ }).click();
    const overframe = card.getByRole("row", { name: /LOB/ }).nth(1);
    await expect(overframe).toContainText("rareté choisie par vous");
    const price = ((await overframe.getByRole("cell").nth(1).textContent()) ?? "").trim();

    await card.getByRole("button", { name: "Ajouter" }).click();
    const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
    await sheet.getByLabel("Set / code d'impression").fill("LOB");
    const rarities = sheet.getByRole("radiogroup", { name: "Rareté" });
    await expect(rarities.getByRole("radio", { name: "Ultra Rare", exact: true })).toBeVisible();
    await rarities.getByRole("radio", { name: "Overframe Ultra Rare" }).click();
    expect(price).toMatch(/\d\s€$/);
    await expect(sheet).toContainText(`Marché : ${price}`);
  });

  test("keeps one price table open: opening another card's closes the first", async ({ page }) => {
    await openApp(page, { path: "/database" });
    const list = page.getByRole("list", { name: "Database" });
    await list.getByRole("button", { name: "Prix par impression" }).first().click();
    await expect(list.getByRole("table")).toHaveCount(1);
    const first = list.getByRole("article").filter({ has: page.getByRole("table") });
    const firstName = await first.getByRole("heading", { level: 3 }).textContent();
    await list.getByRole("button", { name: "Prix par impression" }).first().click();
    await expect(list.getByRole("table")).toHaveCount(1);
    await expect(list.getByRole("button", { name: "Masquer" })).toHaveCount(1);
    const second = list.getByRole("article").filter({ has: page.getByRole("table") });
    await expect(second.getByRole("heading", { level: 3 })).not.toHaveText(firstName ?? "");
    await second.getByRole("button", { name: "Masquer" }).click();
    await expect(list.getByRole("table")).toHaveCount(0);
  });

  test("shows market prices per printing and the copies held", async ({ page }) => {
    await openApp(page, { path: "/database" });
    await page.getByRole("searchbox").fill("magicien sombre");
    // The list before the search shows the card too: wait for the search's, or the row unfolded
    // there would be replaced.
    await expect(page.getByText("pour « magicien sombre »")).toBeVisible();
    const card = page.getByRole("article", { name: "Magicien Sombre" });
    await card.getByRole("button", { name: "Prix par impression" }).click();
    await expect(card.getByRole("table")).toContainText("LOB");
    await expect(card.getByRole("table")).toContainText("≈ rareté estimée d'après le prix");
    // LOB stands for two Cardmarket expansions here: each row says which.
    await expect(card.getByRole("table")).toContainText("Legend of Blue Eyes White Dragon (LDD)");
    await expect(card.getByRole("button", { name: "Voir ce produit SDY sur Cardmarket" })).toBeVisible();
    // The user tells a product's rarity, then gives it back to the import.
    await card.getByRole("button", { name: "Choisir la rareté de ce produit LOB" }).first().click();
    // Every rarity can be chosen, not only those the Database lists for the card in the set.
    await expect(page.getByRole("menuitem", { name: /^Starlight Rare/ })).toBeVisible();
    await page.getByRole("menuitem", { name: /^Ultra Rare/ }).click();
    const lob = card.getByRole("row", { name: /LOB/ }).first();
    await expect(lob).toContainText("rareté choisie par vous");
    await card.getByRole("button", { name: "Choisir la rareté de ce produit LOB" }).first().click();
    await page.getByRole("menuitem", { name: "Rareté déduite par l'import" }).click();
    await expect(lob).not.toContainText("rareté choisie par vous");
    // A product that is not the card leaves the prices, listed apart, then comes back.
    await card.getByRole("button", { name: /^Retirer des prix le produit SDY/ }).click();
    await expect(card.getByRole("table")).not.toContainText("SDY");
    const removed = card.getByRole("region", { name: /Produits retirés par vous/ });
    await expect(removed).toContainText("SDY");
    await removed.getByRole("button", { name: /^Rétablir le produit SDY/ }).click();
    await expect(removed).toBeHidden();
    await expect(card.getByRole("table")).toContainText("SDY");
    await card.getByRole("button", { name: /Voir les exemplaires/ }).click();
    await expect(page.getByRole("searchbox")).toHaveValue('"Magicien Sombre"');
    await expect(page.getByRole("table")).toContainText("SDY");
  });

  test("a card's printings are corrected: one added, one removed then restored", async ({ page }) => {
    await openApp(page, { path: "/database?q=magicien sombre" });
    const card = page.getByRole("article", { name: "Magicien Sombre" });
    await card.getByRole("button", { name: "Corriger les impressions de Magicien Sombre" }).click();
    const dialog = page.getByRole("dialog", { name: "Impressions de Magicien Sombre" });
    await expect(dialog.getByRole("table")).toContainText("LOB-005");

    // Upstream misses a printing: the whole printed code is accepted.
    await dialog.getByRole("button", { name: /^Set : / }).click();
    await page.getByRole("option", { name: /^SDY · / }).click();
    await dialog.getByLabel("Numéro").fill("SDY-F006");
    await dialog.getByLabel("Rareté").click();
    await page.getByRole("option", { name: /Super Rare/ }).click();
    await dialog.getByRole("button", { name: "Ajouter l'impression" }).click();
    await expect(dialog.getByRole("row", { name: /SDY-006 .*Super Rare/ })).toContainText("ajoutée par vous");
    // The same one again is refused, in the form (the set and the rarity stay chosen).
    await dialog.getByLabel("Numéro").fill("006");
    await dialog.getByRole("button", { name: "Ajouter l'impression" }).click();
    await expect(dialog.getByRole("alert")).toContainText("La carte a déjà cette impression.");

    // Upstream lists a wrong one: removed, then restored.
    await dialog.getByRole("button", { name: "Retirer l'impression LOB-005 Ultra Rare" }).click();
    const removed = dialog.getByRole("region", { name: "Retirées par vous" });
    await expect(removed).toContainText("LOB-005");
    await expectAccessible(page, "database printings");
    await removed.getByRole("button", { name: "Rétablir l'impression LOB-005 Ultra Rare" }).click();
    await expect(removed).toBeHidden();
    await expect(dialog.getByRole("table")).toContainText("LOB-005");
  });

  test("a printing added by hand is in the price table, its prices empty until an import prices it", async ({
    page,
  }) => {
    await openApp(page, { path: "/database?q=magicien sombre" });
    const card = page.getByRole("article", { name: "Magicien Sombre" });
    await card.getByRole("button", { name: "Corriger les impressions de Magicien Sombre" }).click();
    const dialog = page.getByRole("dialog", { name: "Impressions de Magicien Sombre" });
    await dialog.getByRole("button", { name: /^Set : / }).click();
    await page.getByRole("option", { name: /^MFC · / }).click();
    await dialog.getByLabel("Numéro").fill("001");
    await dialog.getByLabel("Rareté").click();
    await page.getByRole("option", { name: /Super Rare/ }).click();
    await dialog.getByRole("button", { name: "Ajouter l'impression" }).click();
    await expect(dialog.getByRole("row", { name: /MFC-001/ })).toBeVisible();
    await page.keyboard.press("Escape");

    await card.getByRole("button", { name: "Prix par impression" }).click();
    const added = card.getByRole("row", { name: /MFC/ });
    await expect(added).toContainText("Pas de prix");
    await expect(card.getByRole("row", { name: /LOB/ }).first()).toContainText("€");
  });
});
