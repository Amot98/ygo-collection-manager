import { expect, test } from "@playwright/test";
import { expectAccessible, openApp } from "./helpers";

test.describe("the gallery", () => {
  test("collection: tiles, hover actions, selection, sizes", async ({ page }) => {
    await openApp(page);
    await page.getByRole("radio", { name: "Galerie" }).click();
    const grid = page.getByRole("list", { name: "Ma collection" });
    const tile = grid.getByRole("listitem").first();
    await expect(tile.getByRole("heading")).toBeVisible();

    // S, M, L: the choice outlives reopening the window.
    await page.getByRole("radio", { name: "Petites tuiles" }).click();
    await openApp(page, { path: "/collection?view=gallery" });
    await expect(page.getByRole("radio", { name: "Petites tuiles" })).toHaveAttribute("data-state", "on");
    await page.getByRole("radio", { name: "Tuiles moyennes" }).click();

    // The selection box and the actions show on hover only.
    const box = tile.getByRole("checkbox");
    await expect(box).toBeHidden();
    await tile.hover();
    await expect(box).toBeVisible();
    await expect(tile.getByRole("group", { name: /^Actions sur/ })).toBeVisible();
    await expectAccessible(page, "collection gallery, hover");

    // Once a tile is selected, every box shows and the selection bar replaces the toolbar.
    await box.check();
    await page.mouse.move(0, 0);
    await expect(grid.getByRole("listitem").nth(1).getByRole("checkbox")).toBeVisible();
    await expect(page.getByRole("region", { name: /sélectionnée?s?/ })).toBeVisible();

    // + adds a copy.
    const second = grid.getByRole("listitem").nth(1);
    await second.hover();
    const quantity = second.getByText(/^×\d+$/).first();
    const before = Number((await quantity.textContent())?.replace("×", ""));
    await second.getByRole("button", { name: /^Ajouter un exemplaire de/ }).click();
    await expect(quantity).toHaveText(`×${before + 1}`);
  });

  test("collection: the whole card, card to card with the arrows", async ({ page }) => {
    await openApp(page, { path: "/collection?view=gallery" });
    const grid = page.getByRole("list", { name: "Ma collection" });
    const first = grid.getByRole("listitem").first();
    const firstName = (await first.getByRole("heading").textContent()) ?? "";
    const secondName = (await grid.getByRole("listitem").nth(1).getByRole("heading").textContent()) ?? "";
    await first
      .getByRole("button", { name: /^Voir la carte entière/ })
      .first()
      .focus();
    await page.keyboard.press("Space");
    const preview = page.getByRole("dialog", { name: firstName });
    await expect(preview).toBeVisible();
    await expect(preview.getByText("1 sur")).toBeVisible();
    await expectAccessible(page, "collection preview");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("dialog", { name: secondName })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("Database: tiles to add from, the whole card", async ({ page }) => {
    await openApp(page, { path: "/database?view=gallery" });
    const grid = page.getByRole("list", { name: "Database" });
    const tile = grid.getByRole("listitem").first();
    await expect(tile.getByRole("heading")).toBeVisible();
    await expect(tile.getByRole("checkbox")).toHaveCount(0);
    await tile.hover();
    await expectAccessible(page, "database gallery, hover");
    await tile
      .getByRole("button", { name: /^Voir la carte entière/ })
      .last()
      .click();
    const preview = page.getByRole("dialog");
    await expect(preview.getByRole("button", { name: "Ajouter" })).toBeVisible();
    await expectAccessible(page, "database preview");
    await preview.getByRole("button", { name: "Ajouter" }).click();
    await expect(page.getByRole("dialog", { name: "Ajouter un exemplaire" })).toBeVisible();
  });
});
