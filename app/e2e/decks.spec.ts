import { expect, test } from "@playwright/test";
import { answerFileDialog, expectAccessible, openApp } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-07T10:00:00Z"));
});

const DARK_MAGICIAN = "0193a3c4-0000-7000-8000-00000000d001";

test.describe("Decks", () => {
  test("the home lists the decks, their state and figures", async ({ page }) => {
    await openApp(page, { path: "/decks" });
    await expect(page.getByRole("heading", { name: "Mes decks", level: 1 })).toBeVisible();
    const card = page.getByRole("article").filter({ hasText: "Magicien Sombre — Héritage" });
    // The Main Deck's size only; the three in the tooltip.
    await expect(card.getByText("40 cartes", { exact: true })).toHaveAttribute(
      "title",
      "Main deck : 40 · Extra : 6 · Side : 3",
    );
    await expect(
      page
        .getByRole("article")
        .filter({ hasText: "Yeux Bleus classique" })
        .getByText(/^Valide/),
    ).toBeVisible();
    await expect(
      page
        .getByRole("article")
        .filter({ hasText: "Brouillon sans titre" })
        .getByText("Main incomplet : 23/40"),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /^Decks/ })).toContainText("3 decks");
    await expectAccessible(page, "decks home");
    await page.screenshot({ path: "test-results/decks-home.png" });
  });

  test("no deck yet", async ({ page }) => {
    await openApp(page, { path: "/decks", scenario: "no-decks" });
    await expect(page.getByRole("heading", { name: "Aucun deck pour l'instant" })).toBeVisible();
    await expectAccessible(page, "no decks");
  });

  test("the builder shows the zones, the stats and the Database", async ({ page }) => {
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}` });
    await expect(page.getByRole("heading", { name: "Magicien Sombre — Héritage", level: 1 })).toBeVisible();
    await expect(page.getByRole("region", { name: "Main deck" })).toBeVisible();
    await expect(
      page
        .getByRole("complementary", { name: "Cartes à ajouter" })
        .getByText("Magicien Sombre", { exact: true }),
    ).toBeVisible();
    await expectAccessible(page, "deck builder");
    await page.screenshot({ path: "test-results/deck-builder.png", fullPage: true });
  });

  test("ownership and Genesys checks", async ({ page }) => {
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}?check=ownership` });
    await expect(page.getByText(/Il vous manque \d+ cartes pour ce deck/)).toBeVisible();
    await expectAccessible(page, "ownership check");
    await page.screenshot({ path: "test-results/deck-ownership.png", fullPage: true });
    await page.getByRole("radio", { name: "Genesys" }).click();
    await expect(page.getByText(/Vérification Genesys : ce deck n'est pas jouable/)).toBeVisible();
    await expectAccessible(page, "Genesys check");
    await page.screenshot({ path: "test-results/deck-genesys.png", fullPage: true });
  });

  test("the ownership check follows a change made in the collection", async ({ page }) => {
    await openApp(page, { path: "/decks/0193a3c4-0000-7000-8000-00000000d003?check=ownership" });
    const owned = page.getByRole("heading", { name: "Possession" }).locator("..");
    await expect(owned).toContainText("13/23");
    // A Kuriboh, which the collection lacks and the draft holds three times.
    await page.getByRole("link", { name: /^Collection\s*\d/ }).click();
    await page.getByRole("button", { name: "Ajouter une carte" }).click();
    const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
    await sheet.getByLabel("Nom de la carte").fill("Kuriboh");
    await page.getByRole("option", { name: /^Kuriboh/ }).click();
    await sheet.getByLabel("Set / code d'impression").fill("MRD");
    await sheet
      .getByRole("radiogroup", { name: "Rareté" })
      .getByRole("radio", { name: /Commune/ })
      .click();
    await sheet.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(sheet).toBeHidden();
    await page.getByRole("link", { name: /^Decks/ }).click();
    await page.getByRole("link", { name: "Brouillon sans titre", exact: true }).click();
    await page.getByRole("radio", { name: "Possession" }).click();
    await expect(page.getByRole("heading", { name: "Possession" }).locator("..")).toContainText("14/23");
  });

  test("the opening hand gives the odds of each group, saved with the deck", async ({ page }) => {
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}` });
    const hand = page.getByRole("region", { name: "Main de départ" });
    await expect(hand.getByText(/Regroupez des cartes du Main deck/)).toBeVisible();
    await hand.getByRole("button", { name: "Nouveau groupe" }).click();
    // The groups are part of the deck: a change is a change of the deck, undone like the others.
    await expect(page.getByText("Modifications non enregistrées")).toBeVisible();
    await hand.getByRole("textbox", { name: "Nom du groupe 1" }).fill("Starters");
    await hand.getByRole("textbox", { name: "Nom du groupe 1" }).press("Enter");
    await hand.getByRole("button", { name: /^Cartes du groupe Starters/ }).click();
    await page.getByRole("option", { name: /^Magicien Sombre\s*×3$/ }).click();
    await page.keyboard.press("Escape");
    // 1 − C(37,5)/C(40,5), going first.
    await expect(hand.getByText("Chances pour Starters :").locator("..")).toContainText(/33,8\s%/);
    await expect(hand.getByText("3 ex. sur 40")).toBeVisible();
    await hand.getByRole("radio", { name: "En second · 6" }).click();
    await expect(hand.getByText("Chances pour Starters :").locator("..")).toContainText(/39,4\s%/);
    // Exactly one of the three in 6: 3·C(37,5)/C(40,6).
    await hand.getByRole("combobox", { name: "Condition pour Starters" }).click();
    await page.getByRole("option", { name: "strictement" }).click();
    await expect(hand.getByText("Chances pour Starters :").locator("..")).toContainText(/34,1\s%/);
    // The number is typed, 0 to 6 for « strictement »: none of the three in 6 is C(37,6)/C(40,6).
    const starters = hand.getByRole("spinbutton", { name: "Nombre à piocher pour Starters" });
    await starters.fill("0");
    await expect(hand.getByText("Chances pour Starters :").locator("..")).toContainText(/60,6\s%/);
    // Beyond what a hand holds, the field says so and keeps the last good number.
    await starters.fill("7");
    await expect(starters).toHaveAttribute("aria-invalid", "true");
    await starters.blur();
    await expect(starters).toHaveValue("0");
    await starters.fill("1");
    await expect(hand.getByText("Chances pour Starters :").locator("..")).toContainText(/34,1\s%/);

    // A second group may share the first one's cards and ask for at most so many: both together
    // get their odds.
    await hand.getByRole("button", { name: "Nouveau groupe" }).click();
    await hand.getByRole("button", { name: /^Cartes du groupe Groupe 2/ }).click();
    await page.getByRole("option", { name: /^Magicien Sombre\s*×3$/ }).click();
    await page.getByRole("option", { name: /^Kuriboh/ }).click();
    await page.keyboard.press("Escape");
    await hand.getByRole("combobox", { name: "Condition pour Groupe 2" }).click();
    await page.getByRole("option", { name: "strictement" }).click();
    await hand.getByRole("spinbutton", { name: "Nombre à piocher pour Groupe 2" }).fill("0");
    // None of 6 cards in 6: C(34,6)/C(40,6).
    await expect(hand.getByText("Chances pour Groupe 2 :").locator("..")).toContainText(/35\s%/);
    await expect(hand.getByText("6 ex. sur 40")).toBeVisible();
    await expect(hand.getByText("Tous les groupes à la fois")).toBeVisible();
    await expectAccessible(page, "opening hand");
    await hand.screenshot({ path: "test-results/deck-opening-hand.png" });

    // A card whose last copy leaves the Main Deck leaves its group; undo brings both back.
    await page
      .getByRole("region", { name: "Main deck" })
      .getByRole("button", { name: /^Kuriboh, Main deck, exemplaire 1 sur 3/ })
      .click();
    await page.getByRole("button", { name: "Retirer les 3 exemplaires" }).click();
    await expect(hand.getByText("3 ex. sur 37")).toHaveCount(2);
    await page.keyboard.press("Control+z");
    await expect(hand.getByText("6 ex. sur 40")).toBeVisible();

    // Saved with the deck, found again when it is opened again.
    await page.keyboard.press("Control+s");
    await expect(page.getByText("Deck enregistré")).toBeVisible();
    await page.getByRole("link", { name: "Retour à mes decks" }).click();
    await page.getByRole("link", { name: "Magicien Sombre — Héritage", exact: true }).first().click();
    const reopened = page.getByRole("region", { name: "Main de départ" });
    await expect(reopened.getByRole("textbox", { name: "Nom du groupe 1" })).toHaveValue("Starters");
    await expect(reopened.getByText("Tous les groupes à la fois")).toBeVisible();
    await expect(reopened.getByRole("combobox", { name: "Condition pour Groupe 2" })).toContainText(
      "strictement",
    );
    await expect(reopened.getByRole("spinbutton", { name: "Nombre à piocher pour Groupe 2" })).toHaveValue(
      "0",
    );
    // Going second is a way of reading, kept for every deck.
    await expect(reopened.getByRole("radio", { name: "En second · 6" })).toBeChecked();
    await reopened.getByRole("button", { name: "Supprimer le groupe Groupe 2" }).click();
    await expect(reopened.getByText("Tous les groupes à la fois")).toBeHidden();
  });

  test("the opening hand draws a hand at random and simulates many", async ({ page }) => {
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}` });
    const hand = page.getByRole("region", { name: "Main de départ" });
    const drawn = hand.getByRole("list", { name: "Tirage au hasard" });
    await expect(hand.getByRole("button", { name: "Piocher une carte" })).toBeDisabled();
    await hand.getByRole("button", { name: "Tirer une main" }).click();
    await expect(drawn.getByRole("listitem")).toHaveCount(5);
    // One more card going second, once; a new hand is one click away.
    await hand.getByRole("button", { name: "Piocher une carte" }).click();
    await expect(drawn.getByRole("listitem")).toHaveCount(6);
    await expect(drawn.getByText(/^Pioche ·/)).toBeVisible();
    await expect(hand.getByRole("button", { name: "Piocher une carte" })).toBeDisabled();
    await hand.getByRole("button", { name: "Nouvelle main" }).click();
    await expect(drawn.getByRole("listitem")).toHaveCount(5);

    // A group, then a thousand hands: each card and the group, simulated beside the exact odds.
    await hand.getByRole("button", { name: "Nouveau groupe" }).click();
    await hand.getByRole("button", { name: /^Cartes du groupe Groupe 1/ }).click();
    await page.getByRole("option", { name: /^Magicien Sombre\s*×3$/ }).click();
    await page.keyboard.press("Escape");
    await expect(hand.getByText(/^Groupe 1 : \d — au moins 1, (atteint|manqué)$/)).toBeVisible();
    await hand.getByRole("button", { name: "Simuler" }).click();
    await expect(hand.getByText(/^1\s000 mains de 5 cartes simulées$/)).toBeVisible();
    const byGroup = hand.getByRole("table", { name: "Par groupe" });
    await expect(byGroup.getByRole("row", { name: /Groupe 1/ })).toContainText(/33,8\s%$/);
    const byCard = hand.getByRole("table", { name: "Par carte" });
    await expect(byCard.getByRole("row", { name: /^Magicien Sombre/ })).toContainText(/33,8\s%$/);
    await expectAccessible(page, "opening hand draw");
    await hand.screenshot({ path: "test-results/deck-hand-draw.png" });

    // Ten thousand hands, the most offered, going second.
    await hand.getByRole("radio", { name: "En second · 6" }).click();
    await hand.getByRole("combobox", { name: "Nombre de mains à simuler" }).click();
    await page.getByRole("option", { name: /^10\s000 mains$/ }).click();
    await hand.getByRole("button", { name: "Simuler" }).click();
    await expect(hand.getByText(/^10\s000 mains de 6 cartes simulées$/)).toBeVisible();
    await expect(byCard.getByRole("row", { name: /^Magicien Sombre/ })).toContainText(/39,4\s%$/);

    // A change of the Main Deck puts the draw and the simulation away.
    await page
      .getByRole("region", { name: "Main deck" })
      .getByRole("button", { name: /^Kuriboh, Main deck, exemplaire 1 sur 3/ })
      .click();
    await page.getByRole("button", { name: "Retirer les 3 exemplaires" }).click();
    await expect(drawn).toBeHidden();
    await expect(byCard).toBeHidden();
  });

  test("Genesys points never imported", async ({ page }) => {
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}?check=genesys`, scenario: "genesys-missing" });
    await expect(page.getByText("Points Genesys non importés")).toBeVisible();
    await page.getByRole("link", { name: "Importer les points Genesys" }).click();
    await expect(page.getByRole("radio", { name: "Points Genesys" })).toBeChecked();
  });

  test("a new deck, built with the buttons and the keyboard, saved", async ({ page }) => {
    await openApp(page, { path: "/decks" });
    await page.getByRole("button", { name: "Nouveau deck" }).click();
    const name = page.getByRole("textbox", { name: "Nom du deck" });
    await expect(name).toBeFocused();
    await name.fill("Kuribohs");
    await name.press("Enter");
    await expect(page.getByRole("heading", { name: "Kuribohs", level: 1 })).toBeVisible();
    const panel = page.getByRole("complementary", { name: "Cartes à ajouter" });
    await panel.getByRole("button", { name: "Ajouter Kuriboh au Main deck" }).click();
    await panel.getByRole("button", { name: "Ajouter Kuriboh au Side deck" }).click();
    await panel.getByRole("button", { name: "Ajouter Kuriboh au Main deck" }).click();
    await expect(panel.getByRole("button", { name: "Ajouter Kuriboh au Main deck" })).toBeDisabled();
    // An Extra Deck monster goes to the Extra Deck.
    await panel.getByRole("button", { name: "Ajouter Dragon Poussière d'Étoile à l'Extra deck" }).click();
    await expect(
      page
        .getByRole("region", { name: "Extra deck" })
        .getByRole("button", { name: /^Dragon Poussière d'Étoile/ }),
    ).toBeVisible();
    await expect(page.getByText("Modifications non enregistrées")).toBeVisible();

    // Keyboard: S sends a copy to the other zone, Suppr removes it.
    const main = page.getByRole("region", { name: "Main deck" });
    await main.getByRole("button", { name: /^Kuriboh, Main deck, exemplaire 1 sur 3/ }).focus();
    await page.keyboard.press("s");
    await expect(
      page.getByRole("region", { name: "Side deck" }).getByRole("button", { name: /^Kuriboh/ }),
    ).toHaveCount(2);
    await page.keyboard.press("Control+z");
    await expect(main.getByRole("button", { name: /^Kuriboh/ })).toHaveCount(2);

    await page.keyboard.press("Control+s");
    await expect(page.getByText("Deck enregistré")).toBeVisible();
    await expect(page.getByText("Enregistré", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Mes decks" }).getByRole("link", { name: /Kuribohs/ }),
    ).toBeVisible();
  });

  test("cards are dragged from the Database onto a zone, and between zones", async ({ page }) => {
    // Tall enough for every zone and the dragged card to be on screen together.
    await page.setViewportSize({ width: 1440, height: 1400 });
    await openApp(page, { path: "/decks/nouveau" });
    await page.getByRole("textbox", { name: "Nom du deck" }).press("Escape");
    const panel = page.getByRole("complementary", { name: "Cartes à ajouter" });
    const main = page.getByRole("region", { name: "Main deck" });
    const side = page.getByRole("region", { name: "Side deck" });
    const drag = async (from: import("@playwright/test").Locator, to: import("@playwright/test").Locator) => {
      await to.scrollIntoViewIfNeeded();
      await from.scrollIntoViewIfNeeded();
      const a = await from.boundingBox();
      const b = await to.boundingBox();
      if (!a || !b) throw new Error("not visible");
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2, { steps: 3 });
      // The zone's title bar: always on screen once the zone is.
      await page.mouse.move(b.x + b.width / 2, b.y + 24, { steps: 12 });
      // Once more, after the zones were measured at the drag's start.
      await page.mouse.move(b.x + b.width / 2 + 4, b.y + 26, { steps: 2 });
      await page.mouse.up();
    };
    await drag(panel.getByRole("button", { name: "Glisser Kuriboh" }), main);
    await expect(main.getByRole("button", { name: /^Kuriboh, Main deck/ })).toHaveCount(1);
    // An Extra Deck monster dropped on the Main Deck lands in the Extra Deck.
    await drag(panel.getByRole("button", { name: "Glisser Dragon Poussière d'Étoile" }), main);
    await expect(
      page.getByRole("region", { name: "Extra deck" }).getByRole("button", { name: /^Dragon Poussière/ }),
    ).toHaveCount(1);
    // A copy moves from the Main Deck to the Side Deck.
    await drag(main.getByRole("button", { name: /^Kuriboh, Main deck/ }), side);
    await expect(side.getByRole("button", { name: /^Kuriboh, Side deck/ })).toHaveCount(1);
    await expect(main.getByText("Glissez des cartes ici")).toBeVisible();
    // A forbidden card is refused, with the reason.
    await page.getByRole("searchbox", { name: "Rechercher une carte à ajouter au deck…" }).fill("Pot");
    await page.getByRole("searchbox", { name: "Rechercher une carte à ajouter au deck…" }).press("Enter");
    await drag(panel.getByRole("button", { name: "Glisser Pot de Cupidité" }), main);
    await expect(page.getByText("Pot de Cupidité est Interdite.")).toBeVisible();
  });

  test("a zone's tiles slide aside for a dragged card, its drop targets staying put", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1400 });
    await openApp(page, { path: "/decks/0193a3c4-0000-7000-8000-00000000d001" });
    const main = page.getByRole("region", { name: "Main deck" });
    const tiles = main.getByRole("listitem");
    await expect(tiles).toHaveCount(40);
    const layout = async () =>
      JSON.stringify([
        await main.boundingBox(),
        ...(await tiles.evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return [r.x, r.y];
          }),
        )),
      ]);
    const before = await layout();

    const handle = page
      .getByRole("complementary", { name: "Cartes à ajouter" })
      .getByRole("button", { name: "Glisser Dragon Blanc aux Yeux Bleus" });
    const a = await handle.boundingBox();
    const first = await tiles.first().boundingBox();
    if (!a || !first) throw new Error("not visible");
    // The first row's ten tiles, left to right, as [left, right] edges.
    const row = await tiles.evaluateAll((els) =>
      els.slice(0, 10).map((el) => {
        const r = el.getBoundingClientRect();
        return [r.left, r.right] as const;
      }),
    );
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2, { steps: 3 });
    // Along the first row, through every tile and every gap between two of them.
    const y = first.y + first.height / 2;
    await page.mouse.move(first.x + 4, y, { steps: 12 });
    await expect(main.getByText("+ 1 Dragon Blanc aux Yeux Bleus")).toBeVisible();
    // Each tile's edges and middle, then the middle of the gap after it: every gap is crossed,
    // however narrow.
    const stops = row.flatMap(([left, right], i) => {
      const next = row[i + 1];
      return [left + 1, (left + right) / 2, right - 1, ...(next ? [(right + next[0]) / 2] : [])];
    });
    for (const x of stops) {
      await page.mouse.move(x, y);
      expect(await layout()).toBe(before);
    }
    // Over the left half of the third tile: it and those after it slide one slot on, the first
    // two stay.
    const third = await tiles.nth(2).boundingBox();
    if (!third) throw new Error("not visible");
    await page.mouse.move(third.x + 10, y, { steps: 3 });
    const card = (i: number) => tiles.nth(i).getByRole("button");
    await expect.poll(async () => (await card(2).boundingBox())?.x).toBeCloseTo(third.x + third.width + 3, 0);
    expect((await card(1).boundingBox())?.x).toBeCloseTo(first.x + first.width + 3, 0);
    expect(await layout()).toBe(before);
    if (process.env.DRAG_SHOT) await page.screenshot({ path: process.env.DRAG_SHOT });
    await page.keyboard.press("Escape");
    await page.mouse.up();
  });

  test("a card is dragged with the keyboard", async ({ page }) => {
    await openApp(page, { path: "/decks/nouveau" });
    await page.getByRole("textbox", { name: "Nom du deck" }).press("Escape");
    const handle = page
      .getByRole("complementary", { name: "Cartes à ajouter" })
      .getByRole("button", { name: "Glisser Kuriboh" });
    await handle.focus();
    await page.keyboard.press("Space");
    for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Space");
    await expect(
      page.getByRole("region", { name: "Main deck" }).getByRole("button", { name: /^Kuriboh/ }),
    ).toHaveCount(1);
  });

  test("duplicating a deck with changes asks to save them first", async ({ page }) => {
    await openApp(page, { path: "/decks/0193a3c4-0000-7000-8000-00000000d002" });
    await page.getByRole("button", { name: "Renommer le deck" }).click();
    await page.getByRole("textbox", { name: "Nom du deck" }).fill("Yeux Bleus 2027");
    await page.getByRole("textbox", { name: "Nom du deck" }).press("Enter");
    await page.getByRole("button", { name: "Dupliquer" }).click();
    await page
      .getByRole("dialog", { name: "Enregistrer les modifications ?" })
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    await expect(page.getByText("Deck dupliqué")).toBeVisible();
    const decks = page.getByRole("navigation", { name: "Mes decks" });
    await expect(decks.getByRole("link", { name: /^Yeux Bleus 2027/ })).toBeVisible();
    await expect(decks.getByRole("link", { name: /^Copie de Yeux Bleus 2027/ })).toBeVisible();
  });

  test("a card chosen to illustrate the deck becomes its cover in the lists", async ({ page }) => {
    await openApp(page, { path: "/decks/0193a3c4-0000-7000-8000-00000000d002" });
    const main = page.getByRole("region", { name: "Main deck" });
    await main.getByRole("button", { name: /^Kuriboh, Main deck, exemplaire 1 sur 3/ }).click();
    await page.getByRole("button", { name: "Illustrer le deck avec cette carte" }).click();
    await expect(
      main.getByRole("button", { name: /^Kuriboh, Main deck, exemplaire 1 sur 3.*illustration du deck/ }),
    ).toBeVisible();
    await page.keyboard.press("Control+s");
    await expect(page.getByText("Deck enregistré")).toBeVisible();
    await page.getByRole("link", { name: /^Decks/ }).click();
    // The deck card's fan shows the cover in front (its artwork is named after the card).
    await expect(page.getByRole("article").filter({ hasText: "Yeux Bleus classique" })).toBeVisible();
  });

  test("renaming a deck from my decks keeps its cover", async ({ page }) => {
    await openApp(page, { path: "/decks" });
    await page.getByRole("button", { name: "Actions pour Magicien Sombre — Héritage" }).click();
    await page.getByRole("menuitem", { name: "Renommer" }).click();
    const dialog = page.getByRole("dialog", { name: "Renommer le deck" });
    await dialog.getByRole("textbox").fill("Héritage");
    await dialog.getByRole("button", { name: "Renommer" }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole("link", { name: "Héritage", exact: true }).first().click();
    await expect(
      page.getByRole("region", { name: "Main deck" }).getByRole("button", { name: /illustration du deck/ }),
    ).toHaveCount(3);
  });

  test("Tokens and Skill cards are not offered", async ({ page }) => {
    await openApp(page, { path: "/decks/nouveau" });
    await page.getByRole("textbox", { name: "Nom du deck" }).press("Escape");
    const search = page.getByRole("searchbox", { name: "Rechercher une carte à ajouter au deck…" });
    await search.fill("Bubble");
    await search.press("Enter");
    await expect(
      page.getByRole("complementary", { name: "Cartes à ajouter" }).getByText("Aucune carte ne correspond."),
    ).toBeVisible();
  });

  test("the deck shows as a list and leads back to my decks", async ({ page }) => {
    await openApp(page, { path: "/decks/0193a3c4-0000-7000-8000-00000000d002" });
    await expect(page.getByRole("button", { name: "Historique" })).toBeVisible();
    await page.getByRole("radio", { name: "Liste" }).click();
    const list = page.getByRole("list", { name: "Main deck en liste" });
    await expect(list.getByRole("listitem").first()).toHaveText(/^3\s*Dragon Blanc aux Yeux Bleus$/);
    await page.getByRole("link", { name: "Retour à mes decks" }).click();
    await expect(page.getByRole("heading", { name: "Mes decks", level: 1 })).toBeVisible();
  });

  test("the list view keeps the window from scrolling past the builder", async ({ page }) => {
    // Hidden labels of the opening hand once escaped the deck's scrolling column and lengthened
    // the page itself.
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}?view=list` });
    const hand = page.getByRole("region", { name: "Main de départ" });
    for (let i = 0; i < 4; i++) await hand.getByRole("button", { name: "Nouveau groupe" }).click();
    await expect(hand.getByText("Chances pour Groupe 4 :")).toBeAttached();
    const height = await page.evaluate(() => document.scrollingElement?.scrollHeight ?? 0);
    expect(height).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
  });

  test("the list view edits the deck and shows each check", async ({ page }) => {
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}?view=list` });
    const list = page.getByRole("list", { name: "Main deck en liste" });
    const rows = list.getByRole("listitem");
    const nameOf = async (row: number) =>
      ((await rows.nth(row).getByRole("group").getAttribute("aria-label")) ?? "").replace("Actions sur ", "");
    await expect(rows.nth(0)).toHaveText(/^3\s*Magicien Sombre$/);
    const first = await nameOf(0);
    const second = await nameOf(1);
    const count = page.getByRole("region", { name: "Main deck" }).getByLabel(/^Main deck : \d+ cartes$/);
    const before = parseInt((await count.textContent()) ?? "", 10);

    // Moving the second card up; the focus stays on the row it moved.
    const up = page.getByRole("button", { name: `Monter ${second}` });
    await up.click();
    await expect(rows.nth(0)).toContainText(second);
    await expect(rows.nth(1)).toContainText(first);
    await expect(page.getByRole("button", { name: `Descendre ${second}` })).toBeFocused();

    // One copy out, then back in, then the card out of the zone.
    await page.getByRole("button", { name: `Retirer un exemplaire de ${second}` }).click();
    await expect(count).toHaveText(new RegExp(`^${before - 1}/`));
    await page.getByRole("button", { name: `Ajouter un exemplaire de ${second}` }).click();
    await expect(count).toHaveText(new RegExp(`^${before}/`));
    await page
      .getByRole("button", { name: new RegExp(`^Retirer (les \\d+ exemplaires de )?${second} de la zone$`) })
      .click();
    await expect(list).not.toContainText(second);
    await expectAccessible(page, "deck list view");

    await page.getByRole("radio", { name: "Possession" }).click();
    await expect(list.getByText(/^\d+ manquantes?$/).first()).toBeVisible();
    await page.screenshot({ path: "test-results/deck-list-ownership.png", fullPage: true });
    await page.getByRole("radio", { name: "Genesys" }).click();
    await expect(list.getByText(/ pts$/).first()).toBeVisible();
    await expectAccessible(page, "deck list view, Genesys");
    await page.screenshot({ path: "test-results/deck-list-genesys.png", fullPage: true });
  });

  test("the Database panel is resized by its edge", async ({ page }) => {
    await openApp(page, { path: "/decks/0193a3c4-0000-7000-8000-00000000d002" });
    const handle = page.getByRole("separator", { name: "Largeur du panneau Database" });
    await handle.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(handle).toHaveAttribute("aria-valuenow", "436");
  });

  test("a card of a deck is added to the collection from its menu", async ({ page }) => {
    await openApp(page, { path: "/decks/0193a3c4-0000-7000-8000-00000000d002" });
    await page
      .getByRole("region", { name: "Main deck" })
      .getByRole("button", { name: /^Kuriboh, Main deck, exemplaire 1 sur 3/ })
      .click({ button: "right" });
    await page.getByRole("button", { name: "Ajouter à ma collection…" }).click();
    const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
    await expect(sheet.getByLabel("Nom de la carte")).toHaveValue("Kuriboh");
  });

  test("a refused addition says why", async ({ page }) => {
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}` });
    const search = page.getByRole("searchbox", { name: "Rechercher une carte à ajouter au deck…" });
    await search.fill("Pot");
    await search.press("Enter");
    const panel = page.getByRole("complementary", { name: "Cartes à ajouter" });
    await expect(panel.getByText("Pot de Cupidité")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Ajouter Pot de Cupidité au Main deck" })).toBeDisabled();
    await expect(panel.getByText("Interdite", { exact: true })).toBeVisible();
  });

  test("leaving with changes asks to save", async ({ page }) => {
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}` });
    const main = page.getByRole("region", { name: "Main deck" });
    await main.getByRole("button", { name: /^Kuriboh, Main deck, exemplaire 1 sur 3/ }).focus();
    await page.keyboard.press("Delete");
    await page.getByRole("link", { name: /Yeux Bleus classique/ }).click();
    const dialog = page.getByRole("dialog", { name: "Enregistrer les modifications ?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Annuler" }).click();
    await expect(page.getByRole("heading", { name: "Magicien Sombre — Héritage", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: /Yeux Bleus classique/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Ne pas enregistrer" }).click();
    await expect(page.getByRole("heading", { name: "Yeux Bleus classique", level: 1 })).toBeVisible();
  });

  test("export as ydke, import it back, identical", async ({ page }) => {
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}` });
    await page.getByRole("button", { name: "Exporter" }).click();
    const exporting = page.getByRole("dialog", { name: /Exporter/ });
    await exporting.getByRole("radio", { name: /Lien ydke/ }).click();
    const link = await exporting.getByRole("textbox").inputValue();
    expect(link).toMatch(/^ydke:\/\//);
    await page.keyboard.press("Escape");
    await page.getByRole("main").getByRole("button", { name: "Importer", exact: true }).click();
    const importing = page.getByRole("dialog", { name: "Importer un deck" });
    await importing.getByRole("radio", { name: "Lien ydke://" }).click();
    await importing.getByRole("textbox", { name: "Lien ydke://" }).fill(link);
    await expect(importing.getByText("Main 40 · Extra 6 · Side 3")).toBeVisible();
    await importing.getByRole("textbox", { name: "Nom du deck" }).fill("Héritage bis");
    await importing.getByRole("button", { name: "Importer" }).click();
    await expect(page.getByRole("heading", { name: "Héritage bis", level: 1 })).toBeVisible();
    await expect(page.getByRole("region", { name: "Main deck" }).getByRole("listitem")).toHaveCount(40);
  });

  test("the tournament deck sheet: refused id, PDF created, player remembered", async ({ page }) => {
    await openApp(page, { path: `/decks/${DARK_MAGICIAN}` });
    await page.getByRole("button", { name: "Exporter" }).click();
    const exporting = page.getByRole("dialog", { name: /Exporter/ });
    await exporting.getByRole("radio", { name: /Feuille de tournoi/ }).click();
    await expect(exporting.getByRole("button", { name: "Copier" })).toHaveCount(0);
    await exporting.getByRole("textbox", { name: "Prénom" }).fill("Yugi");
    await exporting.getByRole("textbox", { name: "Nom", exact: true }).fill("Muto");
    await exporting.getByRole("textbox", { name: "Pays" }).fill("France");
    await exporting.getByRole("textbox", { name: "COSSY ID" }).fill("12AB");
    await expectAccessible(page, "deck sheet");

    answerFileDialog(page, "C:/Decks/heritage.pdf");
    await exporting.getByRole("button", { name: "Créer le PDF" }).click();
    await expect(exporting.getByText("Des chiffres seulement, 10 au plus.")).toBeVisible();

    await exporting.getByRole("textbox", { name: "COSSY ID" }).fill("0123456789");
    answerFileDialog(page, "C:/Decks/heritage.pdf");
    await exporting.getByRole("button", { name: "Créer le PDF" }).click();
    await expect(page.getByText("Feuille de deck créée")).toBeVisible();

    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Exporter" }).click();
    await page
      .getByRole("dialog", { name: /Exporter/ })
      .getByRole("radio", { name: /Feuille de tournoi/ })
      .click();
    await expect(page.getByRole("textbox", { name: "COSSY ID" })).toHaveValue("0123456789");
    await expect(page.getByRole("textbox", { name: "Prénom" })).toHaveValue("Yugi");
  });

  test("a .ydk file is imported", async ({ page }) => {
    await openApp(page, { path: "/decks" });
    await page.getByRole("button", { name: "Importer un deck" }).click();
    const importing = page.getByRole("dialog", { name: "Importer un deck" });
    await page.evaluate(() => undefined);
    answerFileDialog(page, "missing.ydk");
    await importing.getByRole("button", { name: "Choisir un fichier…" }).click();
    await expect(importing.getByText("Ce fichier n'a pas pu être lu.")).toBeVisible();
  });

  test("delete, then undo", async ({ page }) => {
    await openApp(page, { path: "/decks" });
    const card = page.getByRole("article").filter({ hasText: "Yeux Bleus classique" });
    await card.getByRole("button", { name: "Actions pour Yeux Bleus classique" }).click();
    await page.getByRole("menuitem", { name: "Supprimer" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Supprimer le deck" }).click();
    await expect(page.getByRole("article").filter({ hasText: "Yeux Bleus classique" })).toHaveCount(0);
    await page
      .getByRole("region", { name: /Notifications/ })
      .getByRole("button", { name: "Annuler" })
      .click();
    await expect(page.getByRole("article").filter({ hasText: "Yeux Bleus classique" })).toHaveCount(1);
  });
});
