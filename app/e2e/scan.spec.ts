import { expect, test } from "@playwright/test";
import { answerFileDialog, expectAccessible, openApp } from "./helpers";

test.describe("Dossier de numérisation", () => {
  test("the linked phone's camera folder is proposed, chosen, changed and turned off", async ({ page }) => {
    await openApp(page, { path: "/settings/collection" });
    const section = page.getByRole("region", { name: "Dossier de numérisation" });
    await section.getByRole("button", { name: "Utiliser le dossier Caméra de Pixel 8 Pro" }).click();
    await expect(page.getByText("Dossier de numérisation choisi")).toBeVisible();
    await expect(section.getByText(/CrossDevice.Pixel 8 Pro.storage.DCIM.Camera/)).toBeVisible();
    await expectAccessible(page, "settings scan folder");

    answerFileDialog(page, "D:/Photos/Cartes");
    await section.getByRole("button", { name: "Changer de dossier" }).click();
    await expect(section.getByText("D:/Photos/Cartes")).toBeVisible();
    await section.getByRole("button", { name: "Désactiver" }).click();
    await expect(page.getByText("Dossier de numérisation désactivé")).toBeVisible();
    await expect(section.getByRole("button", { name: "Choisir un dossier" })).toBeVisible();
    // Nothing waits: no button in the top bar.
    await expect(page.getByRole("button", { name: /à valider/ })).toHaveCount(0);
  });

  test("photos to check fill the form one after the other, and the rest is dismissed", async ({ page }) => {
    await openApp(page, { scenario: "scan-inbox" });
    await page.getByRole("button", { name: "3 photos à valider" }).click();
    const inbox = page.getByRole("dialog", { name: "Photos à valider" });
    await expect(inbox.getByRole("listitem")).toHaveCount(4);
    await expect(inbox.getByRole("listitem").nth(0)).toContainText(
      "par son code imprimé · LOB-005 · FR · 1re édition",
    );
    await expect(inbox.getByRole("listitem").nth(1)).toContainText("set à choisir");
    await expect(inbox.getByRole("listitem").nth(2)).toContainText("Aucune carte reconnue");
    await expect(inbox.getByRole("listitem").nth(3)).toContainText("Lecture de la photo…");
    await expectAccessible(page, "photos to check");

    await inbox.getByRole("listitem").nth(0).getByRole("button", { name: "Ajouter", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
    await expect(sheet.getByLabel("Nom de la carte")).toHaveValue("Magicien Sombre");
    await expect(sheet.getByRole("combobox", { name: "Set / code d'impression" })).toHaveValue("LOB");
    await expect(
      sheet.getByRole("radiogroup", { name: "Rareté" }).getByRole("radio", { name: "Ultra Rare" }),
    ).toBeChecked();
    await expect(sheet.getByRole("status").filter({ hasText: "Reconnue sur la photo" })).toBeVisible();

    // « Ajouter et continuer »: on to the next photo that shows a card.
    await sheet.getByRole("button", { name: "Ajouter et continuer" }).click();
    await expect(sheet.getByLabel("Nom de la carte")).toHaveValue("Magicienne des Ténèbres");
    await expect(sheet.getByRole("status").filter({ hasText: "Choisissez son set" })).toBeVisible();
    await sheet.getByRole("button", { name: "Annuler" }).click();

    await page.getByRole("button", { name: "2 photos à valider" }).click();
    await inbox.getByRole("button", { name: "Ignorer la photo sans carte" }).click();
    await expect(inbox.getByRole("listitem")).toHaveCount(2);
    await inbox.getByRole("listitem").nth(0).getByRole("button", { name: "Ignorer" }).click();
    await expect(inbox.getByRole("listitem")).toHaveCount(1);
  });
});
