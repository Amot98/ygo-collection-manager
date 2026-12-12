import { expect, test } from "@playwright/test";
import { answerFileDialog, expectAccessible, fillDarkMagician, openApp } from "./helpers";

test.describe("Ma collection", () => {
  test("adds a card from the form, and the totals follow", async ({ page }) => {
    await openApp(page);
    const cards = page.getByText("Cartes", { exact: true }).locator("..");
    await expect(cards).toContainText("31");
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = await fillDarkMagician(page);
    await expectAccessible(page, "card form");
    await sheet.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(page.getByText(/Carte ajoutée · Magicien Sombre ×1|Déjà possédée/)).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(cards).toContainText("32");
  });

  test("a photo of a card fills the form: card, set, language, rarity, 1st Edition", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
    await sheet.getByRole("switch", { name: "1re édition" }).click();
    answerFileDialog(page, "C:\\photos\\LOB-EN005 1st.jpg");
    await sheet.getByRole("button", { name: "Depuis une photo" }).click();
    const found = sheet.getByRole("status").filter({ hasText: "Reconnue sur la photo : Magicien Sombre" });
    await expect(found).toContainText("par son code imprimé");
    await expect(found).toContainText("1re édition lue sur la carte");
    await expect(sheet.getByLabel("Nom de la carte")).toHaveValue("Magicien Sombre");
    await expect(sheet.getByRole("combobox", { name: "Set / code d'impression" })).toHaveValue("LOB");
    await expect(sheet.getByRole("combobox", { name: "Langue" })).toContainText("EN");
    // LOB prints it in one rarity only: it is chosen.
    await expect(
      sheet.getByRole("radiogroup", { name: "Rareté" }).getByRole("radio", { name: "Ultra Rare" }),
    ).toBeChecked();
    await expect(sheet.getByRole("switch", { name: "1re édition" })).toBeChecked();
    await expectAccessible(page, "card form, card from a photo");
    await sheet.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(page.getByText(/Carte ajoutée · Magicien Sombre ×1|Déjà possédée/)).toBeVisible();
  });

  test("a photo dropped on the window fills the form; another file is refused", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
    const drop = (names: string[]) =>
      page.evaluate((names) => {
        const files = new DataTransfer();
        for (const name of names) files.items.add(new File(["photo"], name, { type: "image/jpeg" }));
        window.dispatchEvent(new DragEvent("dragover", { dataTransfer: files, cancelable: true }));
        window.dispatchEvent(new DragEvent("drop", { dataTransfer: files, cancelable: true }));
      }, names);
    await drop(["notes.txt"]);
    await expect(sheet.getByRole("alert")).toContainText("« notes.txt » n'est pas une photo");
    await drop(["notes.txt", "SDY-FR006.jpg"]);
    await expect(
      sheet.getByRole("status").filter({ hasText: "Reconnue sur la photo : Magicien Sombre" }),
    ).toBeVisible();
    await expect(sheet.getByRole("alert")).toHaveCount(0);
    await expect(sheet.getByRole("combobox", { name: "Set / code d'impression" })).toHaveValue("SDY");
  });

  test("a photo without a card, or that does not open, says so and keeps the form", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
    answerFileDialog(page, "ticket-de-caisse.jpg");
    await sheet.getByRole("button", { name: "Depuis une photo" }).click();
    await expect(sheet.getByRole("status")).toContainText("Aucune carte reconnue sur cette photo");
    await expectAccessible(page, "card form, photo without a card");
    answerFileDialog(page, "illisible.jpg");
    await sheet.getByRole("button", { name: "Depuis une photo" }).click();
    await expect(sheet.getByRole("alert")).toContainText("Cette photo n'a pas pu être ouverte");
    await expect(sheet.getByLabel("Nom de la carte")).toHaveValue("");
  });

  test("the set is picked from a drop-down list of the card's sets", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
    await sheet.getByLabel("Nom de la carte").fill("Magicien");
    await page.getByRole("option", { name: /^Magicien Sombre/ }).click();
    await sheet.getByRole("button", { name: "Afficher les sets de la carte" }).click();
    const sets = page.getByRole("listbox", { name: "Set / code d'impression" });
    await expect(sets.getByRole("option")).toHaveCount(2);
    await expectAccessible(page, "card form, set list");
    const field = sheet.getByRole("combobox", { name: "Set / code d'impression" });
    await field.press("ArrowDown");
    await field.press("ArrowDown");
    await field.press("Enter");
    await expect(field).toHaveValue("LOB");
    await expect(sets).toBeHidden();
    await expect(sheet).toBeVisible();

    await field.fill("");
    await expect(sets.getByRole("option")).toHaveCount(2);
    await field.press("Escape");
    await expect(sets).toBeHidden();
    await expect(sheet).toBeVisible();
    await field.fill("Z");
    await expect(sets).toBeHidden();
  });

  test("the rarities are named without their code, and « Inconnue » is not offered", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = await fillDarkMagician(page);
    await expect(
      sheet
        .getByRole("radiogroup", { name: "Rareté" })
        .getByRole("radio", { name: "Ultra Rare", exact: true }),
    ).toBeVisible();
    await sheet.getByRole("combobox", { name: "Set / code d'impression" }).fill("ZZZ");
    await sheet.getByRole("combobox", { name: "Rareté" }).click();
    await expect(page.getByRole("option", { name: "Ultra Rare", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: /Inconnue/ })).toHaveCount(0);
  });

  test("a card's name leads to the Database, searched on that exact name", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Voir Magicien Sombre dans la Database" }).first().click();
    await expect(page.getByRole("searchbox")).toHaveValue('"Magicien Sombre"');
    await expect(page.getByRole("article", { name: "Magicien Sombre" })).toBeVisible();
  });

  test("a search narrows the estimated value and the cards to what it matches", async ({ page }) => {
    await openApp(page);
    const value = page.getByText("Valeur estimée", { exact: true }).locator("..");
    const cards = page.getByText("Cartes", { exact: true }).locator("..");
    await expect(cards).toContainText("31");
    const whole = (await value.locator("span").first().textContent()) ?? "";
    await page.getByRole("searchbox").fill("magicien");
    await expect(value).toContainText(`Selon la recherche · sur ${whole} au total`);
    await expect(value.locator("span").first()).not.toHaveText(whole);
    await expect(cards).toContainText("exemplaires correspondants, sur 31");
    await expect(page.getByText("Résultats", { exact: true }).locator("..")).toContainText(
      "pour « magicien »",
    );
    await page.getByRole("searchbox").fill("");
    await expect(value).toContainText("Prix tendance Cardmarket");
    await expect(cards).toContainText("exemplaires dans la collection");
  });

  test("the assistant reads a request apart from the search bar and says what it understood", async ({
    page,
  }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Assistant", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Assistant de recherche" });
    await dialog.getByLabel("Votre demande").fill("dragon lumière niveau 8");
    await dialog.getByLabel("Votre demande").press("Enter");
    await expect(dialog).toBeHidden();
    const reading = page.getByRole("region", { name: "Demande à l'assistant" });
    await expect(reading).toContainText("Assistant : « dragon lumière niveau 8 »");
    await expect(reading.getByText("Attribut : Lumière")).toBeVisible();
    await expect(reading.getByText("Niveau : 8")).toBeVisible();
    await expect(page.getByText("2 résultats")).toBeVisible();
    // The search bar is left alone: it still searches a name.
    await expect(page.getByRole("searchbox")).toHaveValue("");
    await expectAccessible(page, "assistant reading");

    await reading.getByRole("button", { name: "Retirer « niveau 8 » de la demande" }).click();
    await expect(reading).toContainText("Assistant : « dragon lumière »");
    await expect(page.getByText("3 résultats")).toBeVisible();
    await reading.getByRole("button", { name: "Chercher « dragon » dans les noms seulement" }).click();
    await expect(reading).toContainText('Assistant : « "dragon" lumière »');
    await reading.getByRole("button", { name: "Effacer la demande" }).click();
    await expect(reading).toBeHidden();
    await expect(page.getByText("20 résultats")).toBeVisible();
  });

  test("an example of the assistant narrows what the search bar finds, and the other way round", async ({
    page,
  }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Assistant", exact: true }).click();
    await page.getByRole("button", { name: "Chercher « doubles en français »" }).click();
    await expect(page.getByText("2 résultats")).toBeVisible();
    await page.getByRole("searchbox").fill("magicien");
    await expect(page.getByText("1 résultat", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Demande à l'assistant" })).toContainText("Quantité : ≥ 2");
  });

  test("« Ajouter et continuer » keeps the printing and goes back to the name", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = await fillDarkMagician(page);
    await page.keyboard.press("Control+Enter");
    await expect(page.getByText(/Carte ajoutée|Déjà possédée/)).toBeVisible();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel("Nom de la carte")).toBeFocused();
    await expect(sheet.getByLabel("Nom de la carte")).toHaveValue("");
    await expect(sheet.getByText(/^2e carte de cette série/)).toBeVisible();
  });

  test("a failed save keeps everything that was typed", async ({ page }) => {
    await openApp(page, { scenario: "save-error" });
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = await fillDarkMagician(page);
    await sheet.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(sheet.getByRole("alert")).toContainText("Enregistrement impossible — rien n'a été perdu");
    await expect(sheet.getByLabel("Nom de la carte")).toHaveValue("Magicien Sombre");
    await expect(sheet.getByLabel("Set / code d'impression")).toHaveValue("LOB");
    await expect(sheet.getByRole("button", { name: "Réessayer" })).toBeVisible();
  });

  test("filters apply at once, show as chips, and clear", async ({ page }) => {
    await openApp(page);
    await expect(page.getByText("20 résultats")).toBeVisible();
    await page.getByRole("button", { name: /^Rareté : Toutes les raretés/ }).click();
    await page.getByRole("option", { name: /^Ultra Rare/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: /^Retirer le filtre Rareté/ })).toBeVisible();
    const filtered = page.getByText(/^\d+ résultats?$/);
    await expect(filtered).not.toHaveText("20 résultats");
    await page.getByRole("button", { name: "Tout effacer" }).click();
    await expect(page.getByText("20 résultats")).toBeVisible();
  });

  test("a saved filter reapplies its sort with its filters", async ({ page }) => {
    const sort = encodeURIComponent(JSON.stringify([{ field: "PRICE", direction: "desc" }]));
    await openApp(page, { path: `/collection?sort=${sort}&minQuantity=1` });
    await expect(page.getByRole("button", { name: /^Tri : Prix/ })).toBeVisible();
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await page.getByLabel("Nom").fill("Par prix");
    await page.getByRole("dialog").getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(page.getByRole("button", { name: "Par prix", exact: true, pressed: true })).toBeVisible();

    await page.getByRole("button", { name: "Tout effacer" }).click();
    await page.getByRole("button", { name: /^Tri : Prix/ }).click();
    await page.getByRole("button", { name: "Tri par défaut" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Par prix", exact: true, pressed: false })).toBeVisible();

    await page.getByRole("button", { name: "Par prix", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Tri : Prix/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Par prix", exact: true, pressed: true })).toBeVisible();
    await expect(page.getByText("La recherche a échoué")).toBeHidden();
  });

  test("bulk delete says what is lost and can be undone", async ({ page }) => {
    await openApp(page);
    await page.getByRole("checkbox", { name: /^Sélectionner Accesscode/ }).click();
    await page.getByRole("checkbox", { name: /^Sélectionner Cyber Dragon/ }).click();
    await expect(page.getByRole("region", { name: "2 exemplaires sélectionnés" })).toBeVisible();
    await page.getByRole("button", { name: "Supprimer", exact: true }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText("Accesscode Talker");
    await confirm.getByRole("button", { name: "Supprimer" }).click();
    await expect(page.getByRole("checkbox", { name: /^Sélectionner Accesscode/ })).toBeHidden();
    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: /^Sélectionner Accesscode/ })).toBeVisible();
  });

  test("the history lists a change and undoes it", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = await fillDarkMagician(page);
    await sheet.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(sheet).toBeHidden();
    await page.keyboard.press("Control+z");
    await expect(page.getByText("Changement annulé")).toBeVisible();
    await page.getByRole("button", { name: /Historique/ }).click();
    const history = page.getByRole("dialog", { name: "Historique" });
    await expect(history).toContainText("Magicien Sombre");
    await expectAccessible(page, "history");
  });

  test("the estimated value's trend opens its chart, for the collection or a search", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Évolution de la valeur estimée" }).click();
    const dialog = page.getByRole("dialog", { name: "Évolution de la valeur estimée" });
    await expect(dialog).toContainText("Vos cartes d'aujourd'hui");
    await expect(dialog.getByRole("row")).toHaveCount(4);
    const chart = dialog.getByRole("img", { name: /^Valeur estimée :/ });
    await chart.focus();
    await chart.press("Home");
    await expect(dialog.getByText("30/09/2026").first()).toBeVisible();
    await expectAccessible(page, "value history");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page.getByRole("searchbox").fill("magicien");
    await page.getByRole("searchbox").press("Enter");
    await page.getByRole("button", { name: "Évolution de la valeur estimée" }).click();
    await expect(dialog).toContainText("Les cartes de la recherche");
  });

  test("the view by set shows each set's completion and leads to its missing cards", async ({ page }) => {
    await openApp(page);
    await page.getByRole("radio", { name: "Par set" }).click();
    const sets = page.getByRole("list", { name: "Sets de la collection" });
    await expect(sets.getByRole("listitem").first()).toBeVisible();
    await expect(page.getByText(/^\d+ sets?$/)).toBeVisible();
    await expectAccessible(page, "collection by set");
    const first = sets.getByRole("listitem").first();
    await expect(first.getByRole("progressbar")).toBeVisible();

    const missing = sets.getByRole("link", { name: /^Voir les manquantes de / }).first();
    const label = (await missing.getAttribute("aria-label")) ?? "";
    const code = /de (\S+) dans/.exec(label)?.[1] ?? "";
    await missing.click();
    await expect(page.getByRole("link", { name: /Database/ })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("main")).toContainText(code);
  });

  test("the statistics divide the collection up and narrow it to a part", async ({ page }) => {
    await openApp(page);
    await page.getByRole("radio", { name: "Statistiques" }).click();
    const rarities = page.getByRole("list", { name: "Rareté, en exemplaires" });
    await expect(rarities.getByRole("listitem").first()).toBeVisible();
    for (const name of ["Langue", "État", "Set", "Archétype"])
      await expect(page.getByRole("list", { name: `${name}, en exemplaires` })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Tri :/ })).toBeHidden();
    await expectAccessible(page, "collection statistics");

    await page.getByRole("button", { name: "Valeur estimée", exact: true }).click();
    await expect(page.getByRole("list", { name: "Rareté, en valeur estimée" })).toContainText("€");

    const english = page
      .getByRole("list", { name: "Langue, en valeur estimée" })
      .getByRole("button", { name: /English/ });
    await english.click();
    await expect(
      page.getByRole("list", { name: "Langue, en valeur estimée" }).getByRole("listitem"),
    ).toHaveCount(1);
  });

  test("each statistic is drawn as the chart chosen for it, and the choice is kept", async ({ page }) => {
    await openApp(page);
    await page.getByRole("radio", { name: "Statistiques" }).click();
    const rarity = page.getByRole("group", { name: "Graphique : Rareté" });
    await expect(rarity.getByRole("button", { name: "Barres" })).toHaveAttribute("aria-pressed", "true");
    await rarity.getByRole("button", { name: "Camembert" }).click();
    await expect(rarity.getByRole("button", { name: "Camembert" })).toHaveAttribute("aria-pressed", "true");
    const legend = page.getByRole("list", { name: "Rareté, en exemplaires" });
    await expect(legend.getByRole("listitem")).toHaveCount(8);
    await expect(legend).toContainText("autres");

    await page
      .getByRole("group", { name: "Graphique : Set" })
      .getByRole("button", { name: "Histogramme" })
      .click();
    await expect(page.getByRole("list", { name: "Set, en exemplaires" }).getByRole("listitem")).toHaveCount(
      9,
    );
    await expectAccessible(page, "collection statistics as charts");

    await page.getByRole("radio", { name: "Tableau" }).click();
    await page.getByRole("radio", { name: "Statistiques" }).click();
    await expect(
      page.getByRole("group", { name: "Graphique : Rareté" }).getByRole("button", { name: "Camembert" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});
