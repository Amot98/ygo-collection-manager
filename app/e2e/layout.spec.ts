import { expect, test } from "@playwright/test";
import { expectAccessible, openApp } from "./helpers";

test.describe("layout the user adjusts", () => {
  test("the sidebar widens from the keyboard, and keeps its width after a reload", async ({ page }) => {
    await openApp(page);
    const handle = page.getByRole("separator", { name: "Largeur du menu latéral" });
    await expect(handle).toHaveAttribute("aria-valuenow", "304");
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(handle).toHaveAttribute("aria-valuenow", "336");
    const aside = page.locator("aside").first();
    expect((await aside.boundingBox())?.width).toBeCloseTo(336, 0);

    await page.reload();
    await expect(page.getByRole("separator", { name: "Largeur du menu latéral" })).toHaveAttribute(
      "aria-valuenow",
      "336",
    );
    await page.getByRole("separator", { name: "Largeur du menu latéral" }).dblclick();
    await expect(page.getByRole("separator", { name: "Largeur du menu latéral" })).toHaveAttribute(
      "aria-valuenow",
      "304",
    );
  });

  test("a collection column is dragged narrower with the mouse", async ({ page }) => {
    await openApp(page);
    await expect(page.getByText("20 résultats")).toBeVisible();
    const comment = page.getByRole("columnheader", { name: "Commentaire" });
    const handle = page.getByRole("separator", { name: "Largeur de la colonne « Commentaire »" });
    const box = await handle.boundingBox();
    if (!box) throw new Error("no handle");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 64, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(handle).toHaveAttribute("aria-valuenow", "76");
    expect((await comment.boundingBox())?.width).toBeCloseTo(76, 0);
    await expectAccessible(page, "collection, resized");
  });

  test("a card's whole text opens and closes in the Database", async ({ page }) => {
    // Opened already filtered: typing would re-render the list mid-test once the search lands.
    await openApp(page, { path: "/database?q=magicienne" });
    const more = page.getByRole("button", { name: "Lire la suite" });
    await more.click();
    const less = page.getByRole("button", { name: "Réduire" });
    await expect(less).toHaveAttribute("aria-expanded", "true");
    await less.click();
    await expect(page.getByRole("button", { name: "Réduire" })).toBeHidden();
  });

  test("the rarity filter lists rarities by name, never « Inconnue »", async ({ page }) => {
    await openApp(page, { path: "/collection" });
    await page.getByRole("button", { name: /^Rareté : Toutes les raretés/ }).click();
    await expect(page.getByRole("option", { name: /^Quarter Century Rare/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /Inconnue/ })).toHaveCount(0);
  });
});

test.describe("keyboard", () => {
  test("Ctrl+K puts the cursor in the search, from anywhere", async ({ page }) => {
    await openApp(page);
    const search = page.getByRole("searchbox");
    await expect(search).toHaveAttribute("aria-keyshortcuts", "Control+K");
    await page.getByRole("link", { name: /Database/ }).focus();
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("searchbox")).toBeFocused();
  });

  test("Ctrl+1, 2 and 3 open the three spaces, from the search field too", async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole("link", { name: /Database/ })).toHaveAttribute(
      "aria-keyshortcuts",
      "Control+2",
    );
    await page.getByRole("searchbox").focus();
    await page.keyboard.press("Control+2");
    await expect(page.getByRole("link", { name: /Database/ })).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Control+3");
    await expect(page.getByRole("link", { name: /Decks/ })).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Control+1");
    await expect(page.getByRole("link", { name: /Collection/ })).toHaveAttribute("aria-current", "page");
  });

  test("the search syntax shows under the empty search while it has the focus", async ({ page }) => {
    await openApp(page);
    const search = page.getByRole("searchbox");
    const hint = page.getByText("Astuces de recherche");
    await search.focus();
    await expect(hint).toBeVisible();
    await expect(search).toHaveAccessibleDescription(/Despia OR Marqué/);
    await expectAccessible(page, "search syntax hint");

    await search.fill("dark");
    await expect(hint).toBeHidden();
    await search.fill("");
    await expect(hint).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hint).toBeHidden();

    await page.getByRole("link", { name: /Database/ }).click();
    await page.getByRole("searchbox").focus();
    await expect(page.getByText("seul entre guillemets : le nom exact")).toBeVisible();
  });
  test("recent searches show under the empty search, per space, and are searched again", async ({ page }) => {
    await openApp(page);
    const search = page.getByRole("searchbox");
    await search.fill("dark");
    await search.press("Enter");
    await search.fill("blue");
    await search.press("Enter");
    await page.getByRole("search").getByRole("button", { name: "Effacer la recherche" }).click();
    await expect(search).toBeFocused();

    const recent = page.getByRole("region", { name: "Recherches récentes" });
    await expect(recent.getByRole("button", { name: /^Rechercher de nouveau/ })).toHaveText(["blue", "dark"]);
    await expectAccessible(page, "recent searches");

    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(recent.getByRole("button", { name: "Rechercher de nouveau dark" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(search).toHaveValue("dark");
    await expect(search).toBeFocused();

    await page.reload();
    await page.getByRole("searchbox").fill("");
    await page.getByRole("searchbox").focus();
    await expect(recent.getByRole("button", { name: /^Rechercher de nouveau/ })).toHaveText(["dark", "blue"]);
    await recent.getByRole("button", { name: "Retirer blue des recherches récentes" }).click();
    await expect(recent.getByRole("button", { name: /^Rechercher de nouveau/ })).toHaveText(["dark"]);

    await page.getByRole("link", { name: /Database/ }).click();
    await page.getByRole("searchbox").focus();
    await expect(page.getByText("seul entre guillemets : le nom exact")).toBeVisible();
    await expect(recent).toBeHidden();

    await page.getByRole("link", { name: /Collection/ }).click();
    await page.getByRole("searchbox").focus();
    await recent.getByRole("button", { name: "Tout effacer" }).click();
    await expect(recent).toBeHidden();
    await expect(page.getByText("Astuces de recherche")).toBeVisible();
  });
});
