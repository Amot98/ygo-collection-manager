import { describe, expect, it } from "vitest";
import type { Card_Serialize as Card } from "@/bindings";
import {
  allocateOwnership,
  canAdd,
  genesysReport,
  groupCopies,
  maxCopies,
  moveGroup,
  sortZone,
  validateDeck,
  type CardMap,
  type DeckCardInfo,
  type DeckLists,
} from "@/features/decks/rules";
import {
  fileNameOf,
  missingCsv,
  missingList,
  parseTextList,
  parseYdk,
  parseYdke,
  toTextList,
  toYdk,
  toYdke,
} from "@/features/decks/formats";

function card(passcode: number, over: Partial<Card> = {}): Card {
  return {
    passcode,
    name: `Card ${passcode}`,
    description: null,
    pendulumText: null,
    frame: "EFFECT",
    attribute: null,
    cardType: null,
    subtypes: [],
    level: 4,
    atk: null,
    def: null,
    limit: 3,
    extra: false,
    pendulum: false,
    archetype: null,
    genesysPoints: 0,
    ...over,
  };
}

const info = (c: Card, owned = 0, priceCents: number | null = null): DeckCardInfo => ({
  card: c,
  owned,
  priceCents,
});
const map = (...infos: DeckCardInfo[]): CardMap => new Map(infos.map((i) => [i.card.passcode, i]));
const filler = (n: number) => Array.from({ length: n }, (_, i) => 1000 + i);
const withFiller = (n: number, ...infos: DeckCardInfo[]) =>
  map(...filler(n).map((p) => info(card(p))), ...infos);

const MONSTER = card(1);
const LIMITED = card(2, { frame: "SPELL", limit: 1 });
const FORBIDDEN = card(3, { frame: "TRAP", limit: 0 });
const XYZ = card(4, { frame: "XYZ", extra: true, level: 4 });
const LINK = card(5, { frame: "LINK", extra: true, genesysPoints: 0 });
const PENDULUM = card(6, { frame: "PENDULUM", pendulum: true });

describe("adding a card", () => {
  it("counts copies across Main, Extra and Side together", () => {
    const deck: DeckLists = { main: [1, 1], extra: [], side: [1] };
    const result = canAdd(deck, MONSTER, "side");
    expect(result.refusal).toEqual({
      reason: "copies",
      max: 3,
      counts: { main: 2, extra: 0, side: 1, total: 3 },
    });
    expect(canAdd({ main: [1, 1], extra: [], side: [] }, MONSTER, "side").refusal).toBeNull();
  });

  it("follows the banlist: Limited is 1, Forbidden is 0", () => {
    expect(maxCopies(LIMITED)).toBe(1);
    expect(canAdd({ main: [2], extra: [], side: [] }, LIMITED, "main").refusal?.reason).toBe("copies");
    expect(canAdd({ main: [], extra: [], side: [] }, FORBIDDEN, "main").refusal).toEqual({
      reason: "banned",
    });
  });

  it("sends Extra Deck monsters to the Extra Deck and refuses Main Deck cards there", () => {
    expect(canAdd({ main: [], extra: [], side: [] }, XYZ, "main")).toEqual({ zone: "extra", refusal: null });
    expect(canAdd({ main: [], extra: [], side: [] }, XYZ, "side").zone).toBe("side");
    expect(canAdd({ main: [], extra: [], side: [] }, MONSTER, "extra").refusal).toEqual({
      reason: "wrongZone",
      zone: "extra",
    });
  });

  it("never takes a Token or a Skill card", () => {
    const token = card(7, { frame: "TOKEN" });
    expect(canAdd({ main: [], extra: [], side: [] }, token, "main").refusal).toEqual({
      reason: "notPlayable",
    });
    expect(canAdd({ main: [], extra: [], side: [] }, card(8, { frame: "SKILL" }), "side").refusal).toEqual({
      reason: "notPlayable",
    });
  });

  it("refuses a full zone, and a move does not count as a new copy", () => {
    const full: DeckLists = { main: [], extra: filler(15), side: [] };
    expect(canAdd(full, XYZ, "extra").refusal).toEqual({ reason: "zoneFull", zone: "extra", max: 15 });
    const three: DeckLists = { main: [1, 1, 1], extra: [], side: [] };
    expect(canAdd(three, MONSTER, "side", { moving: true }).refusal).toBeNull();
  });
});

describe("validation", () => {
  it("checks 40–60 / 15 / 15", () => {
    const cards = withFiller(61, info(XYZ), info(MONSTER));
    expect(validateDeck({ main: filler(40), extra: [], side: [] }, cards)).toEqual([]);
    expect(validateDeck({ main: filler(39), extra: [], side: [] }, cards)).toEqual([
      { kind: "mainTooSmall", count: 39, min: 40 },
    ]);
    const kinds = validateDeck(
      { main: filler(61), extra: Array(16).fill(4), side: Array(16).fill(1) },
      cards,
    ).map((i) => i.kind);
    expect(kinds.slice(0, 3)).toEqual(["mainTooLarge", "extraTooLarge", "sideTooLarge"]);
  });

  it("flags copies, banned cards and cards in the wrong deck", () => {
    const cards = withFiller(36, info(MONSTER), info(LIMITED), info(FORBIDDEN), info(XYZ));
    const issues = validateDeck({ main: [...filler(36), 1, 1, 2, 4], extra: [1], side: [1, 2, 3] }, cards);
    expect(issues).toContainEqual({ kind: "tooManyCopies", passcode: 1, count: 4, max: 3 });
    expect(issues).toContainEqual({ kind: "tooManyCopies", passcode: 2, count: 2, max: 1 });
    expect(issues).toContainEqual({ kind: "banned", passcode: 3 });
    expect(issues).toContainEqual({ kind: "extraInMain", passcode: 4 });
    expect(issues).toContainEqual({ kind: "mainInExtra", passcode: 1 });
  });
});

describe("ownership", () => {
  it("gives owned copies to the Main Deck, then the Extra, then the Side", () => {
    const cards = map(info(MONSTER, 2, 150), info(XYZ, 1, 200));
    const result = allocateOwnership({ main: [1, 1], extra: [4], side: [1, 4] }, cards);
    expect(result.owned).toEqual({ main: [true, true], extra: [true], side: [false, false] });
    expect(result.missingCount).toBe(2);
    expect(result.missingValueCents).toBe(350);
    expect(
      missingCsv({ main: [1, 1], extra: [4], side: [1, 4] }, cards, [
        "nom",
        "passcode",
        "quantite",
        "prix",
        "total",
      ]),
    ).toBe('nom;passcode;quantite;prix;total\n"Card 1";1;1;1.50;1.50\n"Card 4";4;1;2.00;2.00\n');
  });
});

describe("Genesys", () => {
  it("adds points, compares them with the cap and forbids Link and Pendulum monsters", () => {
    const cards = map(
      info(card(1, { genesysPoints: 33 })),
      info(card(2, { genesysPoints: 50 })),
      info(LINK),
      info(PENDULUM),
    );
    const report = genesysReport({ main: [1, 1, 2, 6], extra: [5], side: [] }, cards, 100);
    expect(report.points).toBe(116);
    expect(report.over).toBe(16);
    expect(report.forbiddenCount).toBe(2);
    expect(report.top[0]).toEqual({ passcode: 1, pts: 66, copies: 2 });
    expect(report.legal).toBe(false);
    expect(genesysReport({ main: [1, 2], extra: [], side: [] }, cards, 100).legal).toBe(true);
    expect(maxCopies(LINK, "genesys")).toBe(0);
  });
});

describe("formats", () => {
  const deck: DeckLists = { main: [46986414, 46986414, 55144522], extra: [84013237], side: [1861629] };

  it("round-trips .ydk and ydke:// unchanged", () => {
    expect(parseYdk(toYdk(deck))).toEqual(deck);
    expect(parseYdke(toYdke(deck))).toEqual(deck);
    expect(parseYdke(toYdke(deck, false))).toEqual({ ...deck, side: [] });
    expect(() => parseYdke("https://example.com")).toThrow("invalidYdke");
  });

  it("reads a .ydk written elsewhere: CRLF, comments and stray lines ignored", () => {
    expect(
      parseYdk(
        "#created by EDOPro\r\n#main\r\n46986414\r\n46986414\r\n  55144522  \r\nnot a card\r\n#extra\r\n84013237\r\n!side\r\n1861629\r\n",
      ),
    ).toEqual(deck);
    expect(parseYdk("")).toEqual({ main: [], extra: [], side: [] });
  });

  it("refuses a ydke:// link whose lists are not base64", () => {
    expect(() => parseYdke("ydke://%%%!!!")).toThrow("invalidYdke");
    expect(parseYdke("  ydke://!!!  ")).toEqual({ main: [], extra: [], side: [] });
  });

  it("lists missing cards with quotes escaped and no price when none is known", () => {
    const cards = map(
      info(card(7, { name: 'The "Big" One' }), 1, null),
      info(card(8, { name: "Raigeki" }), 0, 125),
    );
    const deck = { main: [7, 7, 7, 8], extra: [], side: [] };
    expect(missingCsv(deck, cards, ["n", "p", "q", "u", "t"])).toBe(
      'n;p;q;u;t\n"The ""Big"" One";7;2;;\n"Raigeki";8;1;1.25;1.25\n',
    );
    expect(missingList(deck, cards)).toBe('2 The "Big" One\n1 Raigeki\n');
    expect(missingList(deck, map(info(card(7), 3), info(card(8), 1)))).toBe("\n");
  });

  it("names the exported file without accents, symbols or spaces", () => {
    expect(fileNameOf("Héritage du Dragon !", "ydk")).toBe("heritage-du-dragon.ydk");
    expect(fileNameOf("Blue-Eyes  Chaos", "txt")).toBe("blue-eyes-chaos.txt");
    expect(fileNameOf("青眼の白龍", "ydk")).toBe("deck.ydk");
  });

  it("reads « 3 Nom », « Nom x3 » and sections", () => {
    expect(
      parseTextList(
        "Main Deck:\n3 Magicien Sombre\nPot of Greed x2\n2x Raigeki\n\nExtra (1)\nDecode Talker\nSide\n1 Nibiru",
      ),
    ).toEqual([
      { zone: "main", qty: 3, name: "Magicien Sombre" },
      { zone: "main", qty: 2, name: "Pot of Greed" },
      { zone: "main", qty: 2, name: "Raigeki" },
      { zone: "extra", qty: 1, name: "Decode Talker" },
      { zone: "side", qty: 1, name: "Nibiru" },
    ]);
  });

  it("writes a text list that reads back", () => {
    const cards = map(
      info(card(46986414, { name: "Dark Magician" })),
      info(card(55144522, { name: "Pot of Greed" })),
    );
    const text = toTextList({ main: [46986414, 46986414, 55144522], extra: [], side: [] }, cards, {
      main: "Main",
      extra: "Extra",
      side: "Side",
    });
    expect(text).toBe("Main (3)\n2 Dark Magician\n1 Pot of Greed\n\nExtra (0)\n\nSide (0)\n");
    expect(parseTextList(text)).toEqual([
      { zone: "main", qty: 2, name: "Dark Magician" },
      { zone: "main", qty: 1, name: "Pot of Greed" },
    ]);
  });

  it("sorts by kind, then level, then name", () => {
    const cards = map(
      info(card(1, { frame: "TRAP", name: "A" })),
      info(card(2, { frame: "SPELL", name: "B" })),
      info(card(3, { level: 4, name: "C" })),
      info(card(4, { level: 7, name: "D" })),
    );
    expect(sortZone([1, 2, 3, 4], cards)).toEqual([4, 3, 2, 1]);
  });
});

describe("the list view's order", () => {
  it("groups each card's copies in the order they first appear", () => {
    expect(groupCopies([1, 2, 1, 3, 2, 1])).toEqual([
      [1, 3],
      [2, 2],
      [3, 1],
    ]);
  });

  it("moves every copy of a card up or down, its copies together", () => {
    expect(moveGroup([1, 2, 1, 3], 3, -1)).toEqual([1, 1, 3, 2]);
    expect(moveGroup([1, 2, 1, 3], 1, 1)).toEqual([2, 1, 1, 3]);
  });

  it("stays within the zone and ignores a card it does not hold", () => {
    expect(moveGroup([1, 2], 1, -1)).toEqual([1, 2]);
    expect(moveGroup([1, 2], 2, 5)).toEqual([1, 2]);
    expect(moveGroup([1, 2], 9, 1)).toEqual([1, 2]);
  });
});
