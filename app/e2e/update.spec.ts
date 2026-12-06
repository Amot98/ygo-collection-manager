import { expect, test } from "@playwright/test";
import { expectAccessible, openApp } from "./helpers";

test.describe("automatic updates (D8)", () => {
  test("a new version is announced; installing shows the download, then restarts", async ({ page }) => {
    await openApp(page, { scenario: "update-available" });
    const banner = page.getByRole("status").filter({ hasText: "ygo 1.1.0 est disponible" });
    await expect(banner).toContainText("Vous avez la version 1.0.0");
    // The notes are laid out, in the interface's language only.
    await expect(banner.getByRole("heading", { name: "Nouveautés" })).toBeVisible();
    await expect(banner.getByRole("listitem")).toHaveCount(2);
    await expect(banner).not.toContainText("Custom themes");
    await expect(banner).not.toContainText("###");
    await expectAccessible(page, "update banner");
    await banner.getByRole("button", { name: "Mettre à jour" }).click();
    await expect(banner.getByRole("progressbar")).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __ygoUpdated?: boolean }).__ygoUpdated))
      .toBe(true);
    await expect(banner).toContainText("Installation… ygo va redémarrer");
  });

  test("« Plus tard » hides it until the next launch", async ({ page }) => {
    await openApp(page, { scenario: "update-available" });
    await page.getByRole("button", { name: "Plus tard" }).click();
    await expect(page.getByText("ygo 1.1.0 est disponible")).toHaveCount(0);
  });

  test("nothing is shown when up to date; the preference can check now", async ({ page }) => {
    await openApp(page, { path: "/settings/preferences" });
    await expect(page.getByText(/est disponible/)).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "Rechercher au démarrage" })).toBeChecked();
    await page.getByRole("button", { name: "Rechercher une mise à jour" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "ygo est à jour (version 1.0.0)." }),
    ).toBeVisible();
  });
});
