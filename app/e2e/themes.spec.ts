import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, openApp } from "./helpers";

const SCARLET = "0193a3c4-5d6e-7f80-9a1b-2c3d4e5f6a7b";

const themes = (page: Page) => page.getByRole("group", { name: "Thème" });
const card = (page: Page, name: string) => themes(page).getByRole("button", { name, exact: true });
const activeTheme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);

async function openMenu(page: Page, name: string) {
  await page.getByRole("button", { name: `Actions pour ${name}` }).click();
}

test.describe("Custom themes", () => {
  test("create a theme, preview it in dark and light, save and apply it, go back to the previous one", async ({
    page,
  }) => {
    await openApp(page, { path: "/settings/preferences" });
    await page.getByRole("link", { name: "Créer un thème" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Nouveau thème" })).toBeVisible();

    const save = page.getByRole("button", { name: "Enregistrer et appliquer" });
    await expect(save).toBeDisabled();
    await page.getByLabel("Nom du thème").fill("Forêt");
    await page.getByLabel("Primaire", { exact: true }).fill("1f6f43");
    await expect(page.getByLabel("Primaire", { exact: true })).toHaveValue("#1F6F43");

    const preview = page.locator("[data-theme-preview]");
    await expect(preview).toHaveAttribute("inert", "");
    await expect(preview).toHaveAttribute("style", /--ygo-primary: #1F6F43/);
    await expect(page.getByRole("button", { name: "Sombre · 7/7" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Clair · 7/7" })).toBeVisible();
    await page.getByRole("button", { name: "Clair · 7/7" }).click();
    await expect(preview).toHaveAttribute("style", /color-scheme: light/);
    await expect(page.getByText("Vérifié en mode clair :")).toBeVisible();
    // Nothing applies before saving: the editor itself keeps the active theme.
    expect(await activeTheme(page)).toBe("darkMagician");
    await expectAccessible(page, "theme editor");

    await save.click();
    await expect(page.getByRole("heading", { level: 1, name: "Paramètres" })).toBeVisible();
    await expect(card(page, "Forêt")).toHaveAttribute("aria-pressed", "true");
    const created = await activeTheme(page);
    expect(created).not.toBe("darkMagician");
    const primary = () =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue("--ygo-primary").trim().toUpperCase(),
      );
    await expect.poll(primary).toBe("#1F6F43");
    await expectAccessible(page, "preferences with a custom theme");

    await page.getByRole("button", { name: "Revenir à l'ancien" }).click();
    await expect.poll(() => activeTheme(page)).toBe("darkMagician");
    await expect(card(page, "Magicien Sombre")).toHaveAttribute("aria-pressed", "true");
  });

  test("names must be given and unique, built-in names included; codes must be hexadecimal", async ({
    page,
  }) => {
    await openApp(page, { path: "/settings/themes/new" });
    const name = page.getByLabel("Nom du thème");
    const save = page.getByRole("button", { name: "Enregistrer et appliquer" });

    await name.fill("x");
    await name.fill("");
    await name.blur();
    await expect(page.getByText("Donnez un nom au thème pour l'enregistrer.")).toBeVisible();

    for (const taken of ["écarlate", "MAGICIEN SOMBRE", "Blue-Eyes White Dragon"]) {
      await name.fill(taken);
      await expect(page.getByText("Un thème porte déjà ce nom. Choisissez-en un autre.")).toBeVisible();
      await expect(save).toBeDisabled();
    }
    await name.fill("a".repeat(40));
    await expect(name).toHaveValue("a".repeat(32));

    await name.fill("Néon");
    const accent = page.getByLabel("Accent", { exact: true });
    await accent.fill("#D9A9");
    await expect(page.getByText("Code hexadécimal à 6 chiffres, par ex. #D9A93A")).toBeVisible();
    await expect(save).toBeDisabled();
    // The preview keeps the last valid colour.
    await expect(page.locator("[data-theme-preview]")).toHaveAttribute("style", /--ygo-accent: #D9A93A/);
    await accent.fill("#F2D25C");
    await expect(save).toBeEnabled();
  });

  test("a built-in theme is duplicated like any other", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences" });
    await openMenu(page, "Dragon Blanc aux Yeux Bleus");
    await page.getByRole("menuitem", { name: "Dupliquer" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Nouveau thème" })).toBeVisible();
    await expect(page.getByLabel("Nom du thème")).toHaveValue(/^Dragon Blanc.*\(copie\)$/);
    const copy = await page.getByLabel("Nom du thème").inputValue();
    expect([...copy].length).toBeLessThanOrEqual(32);
    await expect(page.getByRole("button", { name: "Dragon Blanc aux Yeux Bleus" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("button", { name: "Enregistrer et appliquer" }).click();
    await expect(card(page, copy)).toHaveAttribute("aria-pressed", "true");
  });

  test("a built-in theme is edited, then restored as shipped", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences" });
    await openMenu(page, "Dragon Blanc aux Yeux Bleus");
    await page.getByRole("menuitem", { name: "Modifier" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Modifier « Dragon Blanc aux Yeux Bleus »" }),
    ).toBeVisible();
    await page.getByLabel("Nom du thème").fill("Glacier");
    await page.getByLabel("Primaire", { exact: true }).fill("#1F6F43");
    await page.getByRole("button", { name: "Enregistrer et appliquer" }).click();

    await expect(card(page, "Glacier")).toHaveAttribute("aria-pressed", "true");
    expect(await activeTheme(page)).toBe("blueEyes");
    await expect(page.locator('[data-theme-card="blueEyes"]')).toContainText("Fourni · modifié");
    const primary = () =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue("--ygo-primary").trim().toUpperCase(),
      );
    await expect.poll(primary).toBe("#1F6F43");

    await openMenu(page, "Glacier");
    await page.getByRole("menuitem", { name: "Rétablir l'original" }).click();
    await page
      .getByRole("alertdialog", { name: "Rétablir « Glacier » tel que fourni ?" })
      .getByRole("button", { name: "Rétablir l'original" })
      .click();
    await expect(card(page, "Dragon Blanc aux Yeux Bleus")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-theme-card="blueEyes"]')).toContainText("Fourni");
    // The shipped palette, exactly: tokens.json's, not a derivation of its seeds.
    await expect.poll(primary).toBe("#2E6FD1");
  });

  test("a built-in theme is deleted, the undo brings it back, and the last theme stays", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences" });
    await openMenu(page, "Magicien Sombre");
    await page.getByRole("menuitem", { name: "Supprimer" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Supprimer le thème « Magicien Sombre » ?" });
    await expect(confirm).toContainText(
      "C'est le thème actif : l'application repassera sur Dragon Blanc aux Yeux Bleus.",
    );
    await confirm.getByRole("button", { name: "Supprimer le thème" }).click();
    await expect(page.getByText("Thème supprimé · retour à Dragon Blanc aux Yeux Bleus")).toBeVisible();
    await expect(card(page, "Magicien Sombre")).toHaveCount(0);
    expect(await activeTheme(page)).toBe("blueEyes");
    await expect(page.getByRole("button", { name: "Rétablir « Magicien Sombre »" })).toBeVisible();

    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect(card(page, "Magicien Sombre")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Rétablir « Magicien Sombre »" })).toHaveCount(0);

    // Down to one theme: it cannot be deleted.
    for (const name of ["Écarlate", "Dragon Blanc aux Yeux Bleus"]) {
      await openMenu(page, name);
      await page.getByRole("menuitem", { name: "Supprimer" }).click();
      await page.getByRole("button", { name: "Supprimer le thème" }).click();
      await expect(card(page, name)).toHaveCount(0);
    }
    await openMenu(page, "Magicien Sombre");
    await expect(page.getByRole("menuitem", { name: "Supprimer · dernier thème" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Rétablir « Dragon Blanc aux Yeux Bleus »" }).click();
    await expect(card(page, "Dragon Blanc aux Yeux Bleus")).toBeVisible();
  });

  test("rename, then delete the active theme and undo", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences" });
    await openMenu(page, "Écarlate");
    await page.getByRole("menuitem", { name: "Renommer" }).click();
    const dialog = page.getByRole("dialog", { name: "Renommer « Écarlate »" });
    await dialog.getByLabel("Nom du thème").fill("Dragon Blanc aux Yeux Bleus");
    await dialog.getByRole("button", { name: "Enregistrer" }).click();
    await expect(dialog.getByText("Un thème porte déjà ce nom.", { exact: false })).toBeVisible();
    await expectAccessible(page, "rename dialog");
    await dialog.getByLabel("Nom du thème").fill("Braise");
    await dialog.getByRole("button", { name: "Enregistrer" }).click();
    await expect(card(page, "Braise")).toBeVisible();

    await card(page, "Braise").click();
    await expect.poll(() => activeTheme(page)).toBe(SCARLET);
    await openMenu(page, "Braise");
    await page.getByRole("menuitem", { name: "Supprimer" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Supprimer le thème « Braise » ?" });
    await expect(confirm).toContainText(
      "C'est le thème actif : l'application repassera sur Magicien Sombre.",
    );
    await expectAccessible(page, "delete theme");
    await confirm.getByRole("button", { name: "Supprimer le thème" }).click();

    await expect(page.getByText("Thème supprimé · retour à Magicien Sombre")).toBeVisible();
    await expect(card(page, "Braise")).toHaveCount(0);
    expect(await activeTheme(page)).toBe("darkMagician");

    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect(card(page, "Braise")).toHaveAttribute("aria-pressed", "true");
    expect(await activeTheme(page)).toBe(SCARLET);
  });

  test("leaving with unsaved changes asks first; without changes it does not", async ({ page }) => {
    await openApp(page, { path: `/settings/themes/${SCARLET}` });
    await expect(page.getByRole("heading", { level: 1, name: "Modifier « Écarlate »" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { level: 1, name: "Paramètres" })).toBeVisible();

    await openMenu(page, "Écarlate");
    await page.getByRole("menuitem", { name: "Modifier" }).click();
    await page.getByLabel("Secondaire", { exact: true }).fill("#336699");
    await page.keyboard.press("Escape");
    const ask = page.getByRole("alertdialog", { name: "Quitter sans enregistrer ?" });
    await expect(ask).toContainText("Les modifications du thème « Écarlate » seront perdues.");
    await ask.getByRole("button", { name: "Continuer l'édition" }).click();
    await expect(page.getByLabel("Secondaire", { exact: true })).toHaveValue("#336699");

    await page.getByRole("link", { name: "Préférences" }).click();
    await ask.getByRole("button", { name: "Quitter sans enregistrer" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Paramètres" })).toBeVisible();
    expect(await activeTheme(page)).toBe("darkMagician");
  });

  test("Ctrl+S saves, and a retouch that fails a check asks before saving", async ({ page }) => {
    await openApp(page, { path: `/settings/themes/${SCARLET}` });
    await page.getByRole("button", { name: /Réglages avancés/ }).click();
    await page.getByLabel("Surcharge de text.secondary").fill("#333333");
    await expect(page.getByRole("button", { name: "Sombre · 6/7" })).toBeVisible();
    await page.getByLabel("Nom du thème").press("Control+s");
    const ask = page.getByRole("alertdialog", { name: "Enregistrer quand même ?" });
    await expect(ask).toContainText("1 contrôle de lisibilité échoue en mode sombre.");
    await ask.getByRole("button", { name: "Enregistrer quand même" }).click();
    await expect(page.getByText("Thème « Écarlate » enregistré et appliqué")).toBeVisible();
    expect(await activeTheme(page)).toBe(SCARLET);
  });

  test("a failed save loses nothing", async ({ page }) => {
    await openApp(page, { path: "/settings/themes/new", scenario: "save-error" });
    await page.getByLabel("Nom du thème").fill("Néon");
    await page.getByRole("button", { name: "Enregistrer et appliquer" }).click();
    await expect(page.getByText("Impossible d'enregistrer le thème")).toBeVisible();
    await expect(
      page.locator("[data-sonner-toaster]").getByRole("button", { name: "Réessayer" }),
    ).toBeVisible();
    await expect(page.getByLabel("Nom du thème")).toHaveValue("Néon");
  });

  test("custom themes that cannot be read leave the built-in ones", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences", scenario: "themes-unavailable" });
    await expect(page.getByRole("alert")).toContainText("Thèmes personnalisés indisponibles");
    await expect(card(page, "Magicien Sombre")).toBeVisible();
    await expect(page.getByRole("button", { name: "Réessayer" })).toBeVisible();
  });

  test("an active theme that no longer exists falls back on Magicien Sombre", async ({ page }) => {
    await openApp(page, { scenario: "missing-theme" });
    await expect(page.getByText("Le thème choisi est introuvable, retour à Magicien Sombre")).toBeVisible();
    expect(await activeTheme(page)).toBe("darkMagician");
  });

  test("the editor works from the keyboard and its preview takes no focus", async ({ page }) => {
    await openApp(page, { path: "/settings/themes/new" });
    await expect(page.getByLabel("Nom du thème")).toBeFocused();
    const preview = page.locator("[data-theme-preview]");
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      expect(await preview.evaluate((node) => node.contains(document.activeElement))).toBe(false);
    }
  });
});
