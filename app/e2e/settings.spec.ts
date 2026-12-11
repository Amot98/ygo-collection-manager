import { expect, test } from "@playwright/test";
import { answerFileDialog, expectAccessible, openApp } from "./helpers";

test.describe("Paramètres", () => {
  test("exports the collection as CSV and imports it back", async ({ page }) => {
    await openApp(page, { path: "/settings/collection" });
    answerFileDialog(page, "C:/tests/collection.csv");
    await page.getByRole("button", { name: "Exporter en CSV" }).click();
    await expect(page.getByText(/lignes exportées/)).toBeVisible();

    answerFileDialog(page, "C:/tests/collection.csv");
    await page.getByRole("button", { name: "Choisir un fichier CSV…" }).click();
    await expect(page.getByText(/lignes importées/)).toBeVisible();
    await expectAccessible(page, "settings collection");
  });

  test("an unreadable CSV says so without importing anything", async ({ page }) => {
    await openApp(page, { path: "/settings/collection" });
    answerFileDialog(page, "C:/tests/missing.csv");
    await page.getByRole("button", { name: "Choisir un fichier CSV…" }).click();
    await expect(page.getByRole("alert")).toContainText("Le fichier n'a pas pu être lu ou écrit.");
  });

  test("automatic backup: a folder is chosen, backed up at once, and turned off", async ({ page }) => {
    await openApp(page, { path: "/settings/backup" });
    const section = page.getByRole("region", { name: "Sauvegarde automatique" });
    answerFileDialog(page, "G:/Mon Drive/ygo");
    await section.getByRole("button", { name: "Choisir un dossier…" }).click();
    await expect(page.getByText("Sauvegarde automatique activée")).toBeVisible();
    await expect(section.getByText("G:/Mon Drive/ygo")).toBeVisible();
    await expect(section.getByText(/· \d+ lignes/)).toBeVisible();
    await expectAccessible(page, "settings backup");

    await section.getByRole("button", { name: "Sauvegarder maintenant" }).click();
    await expect(page.getByText("Collection sauvegardée")).toBeVisible();

    // The corrections file written next to the CSV is read back.
    answerFileDialog(page, "G:/Mon Drive/ygo/ygo-corrections.json");
    await section.getByRole("button", { name: "Restaurer les corrections…" }).click();
    await expect(page.getByText("Corrections restaurées")).toBeVisible();

    await section.getByRole("button", { name: "Désactiver" }).click();
    await expect(section.getByRole("button", { name: "Choisir un dossier…" })).toBeVisible();
  });

  test("a backup folder that cannot be written says so", async ({ page }) => {
    await openApp(page, { path: "/settings/backup", scenario: "backup-failing" });
    const section = page.getByRole("region", { name: "Sauvegarde automatique" });
    await expect(section.getByRole("alert")).toContainText("a échoué");
    await section.getByRole("button", { name: "Sauvegarder maintenant" }).click();
    await expect(page.getByText("Le fichier n'a pas pu être lu ou écrit.").first()).toBeVisible();
    await expectAccessible(page, "settings backup failing");
  });

  test("a price file in the wrong slot is named, and import waits for three good ones", async ({ page }) => {
    await openApp(page, { path: "/settings/data" });
    await page.getByRole("button", { name: "Depuis des fichiers déjà téléchargés" }).click();
    const importPrices = page.getByRole("button", { name: "Importer les prix", exact: true });
    answerFileDialog(page, "C:/dl/products_nonsingles_3.json");
    await page
      .getByRole("group", { name: "Cartes à l'unité" })
      .getByRole("button", { name: "Choisir le fichier…" })
      .click();
    await expect(page.getByRole("group", { name: "Cartes à l'unité" }).getByRole("alert")).toContainText(
      "C'est le fichier « Produits scellés »",
    );
    await expect(importPrices).toBeDisabled();

    for (const [slot, file] of <[string, string][]>[
      ["Guide des prix", "C:/dl/price_guide_3.json"],
      ["Cartes à l'unité", "C:/dl/products_singles_3.json"],
      ["Produits scellés", "C:/dl/products_nonsingles_3.json"],
    ]) {
      answerFileDialog(page, file);
      await page
        .getByRole("group", { name: slot })
        .getByRole("button", { name: /^(Choisir|Changer)/ })
        .click();
      await expect(page.getByRole("group", { name: slot })).toContainText("lignes");
    }
    await expect(importPrices).toBeEnabled();
    await expectAccessible(page, "settings data");
  });

  test("prices are downloaded and imported in one click, and the download can be stopped", async ({
    page,
  }) => {
    await openApp(page, { path: "/settings/data", scenario: "slow" });
    const download = page.getByRole("button", { name: "Télécharger et importer les prix" });
    await download.click();
    const task = page.getByRole("article", { name: "Prix Cardmarket" });
    await expect(task).toContainText("Téléchargement");
    await expectAccessible(page, "settings data, prices downloading");
    await task.getByRole("button", { name: "Interrompre" }).click();
    await expect(task).toContainText("Interrompu", { timeout: 15_000 });
    await expect(task).toContainText("Rien n'a été écrit");
    await task.getByRole("button", { name: "Relancer" }).click();
    await expect(page.getByRole("article", { name: "Prix Cardmarket" }).first()).toContainText("Terminé", {
      timeout: 30_000,
    });
  });

  test("a failed price download explains itself", async ({ page }) => {
    await openApp(page, { path: "/settings/data", scenario: "import-failing" });
    await page.getByRole("button", { name: "Télécharger et importer les prix" }).click();
    const task = page.getByRole("article", { name: "Prix Cardmarket" });
    await expect(task).toContainText("Échec", { timeout: 15_000 });
    await expect(task.getByRole("alert")).toContainText("503");
    await expect(task.getByRole("button", { name: "Relancer" })).toBeVisible();
  });

  test("three price files chosen together are filed by kind and imported at once", async ({ page }) => {
    await openApp(page, { path: "/settings/data" });
    await page.getByRole("button", { name: "Depuis des fichiers déjà téléchargés" }).click();
    answerFileDialog(
      page,
      "C:/dl/products_nonsingles_3.json;C:/dl/notes.json;C:/dl/price_guide_3.json;C:/dl/products_singles_3.json",
    );
    await page.getByRole("button", { name: "Choisir les fichiers…" }).click();
    for (const slot of ["Guide des prix", "Cartes à l'unité", "Produits scellés"])
      await expect(page.getByRole("group", { name: slot })).toContainText("lignes");
    await expect(page.getByText("Ce fichier n'est pas un export Cardmarket")).toBeVisible();
    await expect(page.getByText("notes.json")).toBeVisible();
    const tasks = page.getByRole("region", { name: "Tâches récentes" });
    await expect(tasks).toContainText("Prix Cardmarket");
    await expectAccessible(page, "settings data, files chosen together");
  });

  test("price files dropped on the window are filed and imported", async ({ page }) => {
    await openApp(page, { path: "/settings/data" });
    // The price import listens for drops once it is on screen: dropping earlier drops nothing.
    await expect(page.getByRole("region", { name: "Import des prix Cardmarket" })).toBeVisible();
    await page.evaluate(() => {
      const files = new DataTransfer();
      for (const name of ["price_guide_3.json", "products_singles_3.json", "products_nonsingles_3.json"])
        files.items.add(new File(["{}"], name, { type: "application/json" }));
      window.dispatchEvent(new DragEvent("dragover", { dataTransfer: files, cancelable: true }));
      window.dispatchEvent(new DragEvent("drop", { dataTransfer: files, cancelable: true }));
    });
    await expect(page.getByRole("group", { name: "Produits scellés" })).toContainText(
      "products_nonsingles_3.json",
    );
    await expect(page.getByRole("region", { name: "Tâches récentes" })).toContainText("Prix Cardmarket");
  });

  test("the Database import names what each scope will import", async ({ page }) => {
    await openApp(page, { path: "/settings/data" });
    const scopes = page.getByRole("radiogroup", { name: "Que voulez-vous importer ?" });
    await expect(page.getByRole("button", { name: "Importer toute la Database" })).toBeEnabled();

    await scopes.getByRole("radio", { name: "Un set" }).click();
    await expect(page.getByRole("button", { name: "Importer le set" })).toBeDisabled();
    await page.getByLabel("Code du set").fill("lo");
    await page.getByRole("option", { name: /Legend of Blue Eyes/ }).click();
    await expect(page.getByLabel("Code du set")).toHaveValue("LOB");
    await expect(page.getByText("Legend of Blue Eyes White Dragon", { exact: false }).first()).toBeVisible();
    await page.getByRole("checkbox", { name: /Forcer la mise à jour/ }).click();
    await expect(page.getByText(/Forcé : impressions/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Importer le set LOB" })).toBeEnabled();
    await expectAccessible(page, "database import, set");

    await scopes.getByRole("radio", { name: "Une carte" }).click();
    await page.getByLabel("Passcode").fill("8963113");
    await expect(page.getByRole("alert")).toHaveText("Le passcode compte 8 chiffres (7 saisis).");
    await expect(page.getByRole("button", { name: "Importer la carte" })).toBeDisabled();
    await page.getByLabel("Passcode").fill("89631139");
    await expect(page.getByText(/Déjà dans la Database · \d+ impression/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Mettre à jour Dragon Blanc aux Yeux Bleus" }),
    ).toBeEnabled();
    await page.getByLabel("Passcode").fill("12345678");
    await expect(page.getByText("Pas encore dans la Database : elle sera cherchée en ligne.")).toBeVisible();
    await expectAccessible(page, "database import, card");

    await scopes.getByRole("radio", { name: "Banlist seule" }).click();
    await expect(page.getByText(/Banlist actuelle · TCG/)).toBeVisible();
    await page.getByRole("button", { name: "Mettre à jour la banlist" }).click();
    await expect(page.getByRole("article", { name: "Database" })).toContainText("Banlist seule");
    await expectAccessible(page, "database import, banlist");
  });

  test("a price update points out the collection's cards that moved, past the chosen threshold", async ({ page }) => {
    await openApp(page, { path: "/settings/data" });
    const threshold = page.getByLabel("Signaler les cartes de ma collection dont le prix bouge d'au moins");
    await expect(threshold).toHaveValue("10");
    await page.getByRole("button", { name: "Voir les variations" }).click();
    const dialog = page.getByRole("dialog", { name: "Variations de prix" });
    await expect(dialog).toContainText("Aucune carte de votre collection n'a bougé d'au moins 10 %");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Télécharger et importer les prix" }).click();
    await expect(page.getByText(/cartes de votre collection ont bougé d'au moins 10 %/)).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Variations", exact: true }).click();
    await expect(dialog.getByRole("row").nth(1)).toBeVisible();
    await expect(dialog.getByRole("columnheader", { name: "Variation" })).toBeVisible();
    await expectAccessible(page, "price moves");
    await page.keyboard.press("Escape");

    await threshold.fill("90");
    await page.getByRole("button", { name: "Voir les variations" }).click();
    await expect(dialog).toContainText("Aucune carte de votre collection n'a bougé d'au moins 90 %");
    await page.keyboard.press("Escape");
    await threshold.fill("0");
    await expect(threshold).toHaveAttribute("aria-invalid", "true");
  });

  test("a banlist update names the decks it made illegal", async ({ page }) => {
    await openApp(page, { path: "/settings/data?scope=BANLIST" });
    await page.getByRole("button", { name: "Mettre à jour la banlist" }).click();
    await expect(page.getByText("3 decks ne sont plus légaux", { exact: true })).toBeVisible({ timeout: 15_000 });
    const task = page.getByRole("article", { name: "Database" });
    await expect(task).toContainText("3 decks ne sont plus légaux avec cette banlist");
    await expectAccessible(page, "banlist update, decks made illegal");
    await task.getByRole("link", { name: "Yeux Bleus classique" }).click();
    await expect(page.getByRole("heading", { name: "Yeux Bleus classique", level: 1 })).toBeVisible();
  });

  test("a Database import shows its stages and can be stopped", async ({ page }) => {
    await openApp(page, { path: "/settings/data", scenario: "slow" });
    await page.getByRole("button", { name: "Importer toute la Database" }).click();
    const task = page.getByRole("article", { name: "Database" });
    await expect(task).toContainText("En cours");
    await expect(page.getByRole("link", { name: /Import en cours/ })).toBeVisible();
    await task.getByRole("button", { name: "Interrompre" }).click();
    await expect(task).toContainText("Interrompu", { timeout: 15_000 });
    await expect(task.getByRole("button", { name: "Relancer" })).toBeVisible();
  });

  test("a failed import explains itself and can be relaunched", async ({ page }) => {
    await openApp(page, { path: "/settings/data", scenario: "import-failing" });
    await page.getByRole("button", { name: "Importer toute la Database" }).click();
    const task = page.getByRole("article", { name: "Database" });
    await expect(task).toContainText("Échec", { timeout: 15_000 });
    await expect(task.getByRole("alert")).toBeVisible();
    await expect(task.getByRole("button", { name: "Relancer" })).toBeVisible();
  });

  test("« Nouveautés » shows the installed version's notes, not the unreleased ones", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences" });
    await page.getByRole("link", { name: "Nouveautés" }).click();
    const installed = page.getByRole("article", { name: "Version 1.0.0" });
    await expect(installed).toBeVisible();
    await expect(installed.getByText("Installée")).toBeVisible();
    await expect(installed.getByRole("heading", { name: "Nouveautés" })).toBeVisible();
    await expect(page.getByRole("article", { name: /^Version 1\.0\.1/ })).toHaveCount(0);
    await expectAccessible(page, "release notes");
  });

  test("exports the settings as JSON and imports them back after a confirmation", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences" });
    const section = page.getByRole("region", { name: "Fichier de paramètres" });
    answerFileDialog(page, "C:/tests/ygo-parametres.json");
    await section.getByRole("button", { name: "Exporter les paramètres" }).click();
    await expect(page.getByText("Paramètres exportés")).toBeVisible();

    await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: "Clair" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-mode", "light");

    answerFileDialog(page, "C:/tests/ygo-parametres.json");
    await section.getByRole("button", { name: "Importer des paramètres…" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Remplacer vos paramètres ?" });
    await expect(dialog).toContainText("ygo-parametres.json");
    await expectAccessible(page, "settings file import");
    await dialog.getByRole("button", { name: "Remplacer" }).click();
    await expect(page.getByText("Paramètres importés")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
  });

  test("a file that is not a settings file is refused without changing anything", async ({ page }) => {
    await openApp(page, { path: "/settings/collection" });
    answerFileDialog(page, "C:/tests/collection.csv");
    await page.getByRole("button", { name: "Exporter en CSV" }).click();
    await expect(page.getByText(/lignes exportées/)).toBeVisible();

    await page.getByRole("link", { name: "Préférences" }).click();
    const section = page.getByRole("region", { name: "Fichier de paramètres" });
    answerFileDialog(page, "C:/tests/collection.csv");
    await section.getByRole("button", { name: "Importer des paramètres…" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remplacer" }).click();
    await expect(section.getByRole("alert")).toContainText("n'est pas un fichier de paramètres ygo valide");
  });

  test("the card language is a preference", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences" });
    await page.getByRole("combobox", { name: "Langue des cartes" }).click();
    await page.getByRole("option", { name: "Anglais" }).click();
    await page.getByRole("link", { name: /Database/ }).click();
    await page.getByRole("searchbox").fill("dark magician");
    await expect(page.getByRole("heading", { level: 3, name: "Dark Magician", exact: true })).toBeVisible();
  });
});
