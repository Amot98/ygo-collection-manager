import { expect, test } from "@playwright/test";
import { expectAccessible, openApp } from "./helpers";

test.describe("states", () => {
  test("first launch: welcome, then the empty catalogue and its steps", async ({ page }) => {
    await openApp(page, { scenario: "first-launch" });
    const welcome = page.getByRole("dialog", { name: "Bienvenue dans ygo" });
    await expect(welcome).toBeVisible();
    await expectAccessible(page, "welcome");
    await welcome.getByRole("button", { name: "Plus tard" }).click();
    await expect(page.getByRole("heading", { name: "Le catalogue est vide" })).toBeVisible();
    await expect(page.getByRole("searchbox")).toBeEnabled();
    await page.getByRole("link", { name: /Database/ }).click();
    await expect(page.getByRole("searchbox")).toBeDisabled();
    await expectAccessible(page, "first launch");
  });

  test("empty collection: two ways to start", async ({ page }) => {
    await openApp(page, { scenario: "empty-collection" });
    await expect(page.getByRole("heading", { name: "Votre collection est vide" })).toBeVisible();
    await page.getByRole("button", { name: "Importer un CSV" }).click();
    await expect(page.getByRole("heading", { name: "Importer un CSV" })).toBeVisible();
  });

  test("no result: says why and how to widen", async ({ page }) => {
    await openApp(page);
    await page.getByRole("searchbox").fill("zzzz introuvable");
    await expect(page.getByRole("heading", { name: "Aucun résultat" })).toBeVisible();
    await expect(page.getByText("Rien ne correspond à « zzzz introuvable »")).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Effacer la recherche" }).click();
    await expect(page.getByText("20 résultats")).toBeVisible();
  });

  test("loading: skeletons shaped like the rows", async ({ page }) => {
    await openApp(page, { scenario: "slow" });
    await expect(page.locator("[aria-busy=true]").first()).toBeVisible();
    await expect(page.getByText("20 résultats")).toBeVisible({ timeout: 10_000 });
  });
});
