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

  test("a price file in the wrong slot is named, and import waits for three good ones", async ({ page }) => {
    await openApp(page, { path: "/settings/data" });
    const importPrices = page.getByRole("button", { name: "Importer les prix" });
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

  test("a catalogue import shows its stages and can be stopped", async ({ page }) => {
    await openApp(page, { path: "/settings/data", scenario: "slow" });
    await page.getByRole("button", { name: "Lancer l'import" }).click();
    const task = page.getByRole("article", { name: "Catalogue" });
    await expect(task).toContainText("En cours");
    await expect(page.getByRole("link", { name: /Import en cours/ })).toBeVisible();
    await task.getByRole("button", { name: "Interrompre" }).click();
    await expect(task).toContainText("Interrompu", { timeout: 15_000 });
    await expect(task.getByRole("button", { name: "Relancer" })).toBeVisible();
  });

  test("a failed import explains itself and can be relaunched", async ({ page }) => {
    await openApp(page, { path: "/settings/data", scenario: "import-failing" });
    await page.getByRole("button", { name: "Lancer l'import" }).click();
    const task = page.getByRole("article", { name: "Catalogue" });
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

  test("the card language is a preference", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences" });
    await page.getByRole("combobox", { name: "Langue des cartes" }).click();
    await page.getByRole("option", { name: "Anglais" }).click();
    await page.getByRole("link", { name: /Database/ }).click();
    await page.getByRole("searchbox").fill("dark magician");
    await expect(page.getByRole("heading", { level: 3, name: "Dark Magician", exact: true })).toBeVisible();
  });
});
