import { expect, test } from "@playwright/test";
import { expectAccessible, openApp } from "./helpers";

test.describe("help", () => {
  test("shortcuts, data folder, sources and their terms", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Aide et bienvenue" }).click();
    const help = page.getByRole("dialog", { name: "Aide" });
    await expect(help).toContainText("ygo 1.0.0");
    await expect(help).toContainText("Annuler le dernier changement");
    await expect(help).toContainText("C:\\Users\\demo\\.ygo");
    await expect(help).toContainText("© KONAMI");
    await expect(help.getByRole("button", { name: "CC BY-SA 4.0" })).toBeVisible();
    await expectAccessible(page, "help");

    const tab = page.waitForEvent("popup");
    await help.getByRole("button", { name: "YAML Yugi" }).click();
    expect((await tab).url()).toContain("github.com/DawnbrandBots/yaml-yugi");

    await help.getByRole("button", { name: "Revoir l'accueil" }).click();
    await expect(page.getByRole("dialog", { name: "Bienvenue dans ygo" })).toBeVisible();
  });
});

test.describe("closing the window", () => {
  const requestClose = (page: import("@playwright/test").Page) =>
    page.evaluate(() => (window as unknown as { __ygoRequestClose: () => boolean }).__ygoRequestClose());

  test("closes at once when nothing runs", async ({ page }) => {
    await openApp(page);
    await expect(page.getByText("20 résultats")).toBeVisible();
    expect(await requestClose(page)).toBe(true);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  });

  test("asks first while an import runs; staying keeps it running, quitting stops it", async ({ page }) => {
    // Steps of 3 s: the import is still running when « Quitter quand même » is clicked.
    await page.goto(`/?scenario=default&importStep=3000&path=${encodeURIComponent("/settings/data")}`);
    await page.getByRole("button", { name: "Importer toute la Database" }).click();
    await expect(page.getByRole("article", { name: "Database" })).toContainText("En cours");

    expect(await requestClose(page)).toBe(false);
    const ask = page.getByRole("alertdialog", { name: "Un import est en cours" });
    await expect(ask).toContainText("Quitter maintenant interrompt l'import.");
    await expectAccessible(page, "close guard");
    await ask.getByRole("button", { name: "Continuer l'import" }).click();
    await expect(ask).toBeHidden();
    await expect(page.getByRole("article", { name: "Database" })).toContainText("En cours");

    expect(await requestClose(page)).toBe(false);
    await ask.getByRole("button", { name: "Quitter quand même" }).click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __ygoClosed?: boolean }).__ygoClosed))
      .toBe(true);
    await expect(page.getByRole("article", { name: "Database" })).toContainText(/Arrêt demandé|Interrompu/);
  });
});
