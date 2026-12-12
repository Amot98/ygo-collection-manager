/**
 * The deck builder's rules: sizes, copies (across Main, Extra and Side together), the banlist,
 * which cards go in the Extra Deck, where an added card lands, ownership and the Genesys check.
 * Pure functions over passcodes; `crates/ygo-core/src/decks/rules.rs` holds the same rules for
 * the summaries the core works out.
 *
 * Nothing here blocks a save: an invalid deck is a draft. `canAdd` only refuses an addition the
 * Advanced format would never allow (a fourth copy, a Forbidden card, a full zone, a Main Deck
 * card dropped on the Extra Deck). Genesys is a check, never a refusal.
 */
import type { Card_Serialize as Card, DatabaseItem_Serialize as DatabaseItem, DeckIssue } from "@/bindings";

export type Zone = "main" | "extra" | "side";
export const ZONES: readonly Zone[] = ["main", "extra", "side"];

/** A card as the rules see it: the Database card, copies owned (every printing), cheapest trend. */
export type DeckCardInfo = { card: Card; owned: number; priceCents: number | null };
export type CardMap = ReadonlyMap<number, DeckCardInfo>;

/** A Database search result as the rules see it. */
export const infoOf = (item: DatabaseItem): DeckCardInfo => ({
  card: item.card,
  owned: item.owned,
  priceCents: item.price?.trendCents ?? null,
});

/** The three lists of a deck: passcodes, one per copy, in display order. */
export type DeckLists = { main: number[]; extra: number[]; side: number[] };

export const LIMITS = { mainMin: 40, mainMax: 60, extraMax: 15, sideMax: 15, copies: 3 } as const;
export const ZONE_MAX: Record<Zone, number> = {
  main: LIMITS.mainMax,
  extra: LIMITS.extraMax,
  side: LIMITS.sideMax,
};

export const emptyLists = (): DeckLists => ({ main: [], extra: [], side: [] });
export const allCopies = (deck: DeckLists) => [...deck.main, ...deck.extra, ...deck.side];

/** Tokens and Skill cards are never part of a deck. */
export const isPlayable = (card: Card) => card.frame !== "TOKEN" && card.frame !== "SKILL";

/** Link and Pendulum monsters are not played in Genesys. */
export const forbiddenInGenesys = (card: Card) => card.frame === "LINK" || card.pendulum;

/** Copies allowed, all zones together: the banlist in Advanced, Link and Pendulum at 0 in Genesys. */
export function maxCopies(card: Card, format: "advanced" | "genesys" = "advanced"): number {
  if (format === "genesys") return forbiddenInGenesys(card) ? 0 : LIMITS.copies;
  return Math.min(card.limit, LIMITS.copies);
}

export function countCopies(deck: DeckLists, passcode: number) {
  const n = (zone: number[]) => zone.filter((p) => p === passcode).length;
  const main = n(deck.main);
  const extra = n(deck.extra);
  const side = n(deck.side);
  return { main, extra, side, total: main + extra + side };
}
export type Copies = ReturnType<typeof countCopies>;

/** Where « + Main » or a drop on the Main Deck puts a card: Extra Deck monsters go to the Extra. */
export function resolveZone(card: Card, requested: Zone): Zone {
  if (requested === "side") return "side";
  return card.extra ? "extra" : "main";
}

export type AddRefusal =
  | { reason: "notPlayable" }
  | { reason: "copies"; max: number; counts: Copies }
  | { reason: "banned" }
  | { reason: "zoneFull"; zone: Zone; max: number }
  | { reason: "wrongZone"; zone: Zone };

/**
 * Whether `card` may be added on `requested` (a click or a drop), and where it lands. `moving`:
 * the copy comes from another zone of the same deck, so it is already counted.
 */
export function canAdd(
  deck: DeckLists,
  card: Card,
  requested: Zone,
  { moving = false }: { moving?: boolean } = {},
): { zone: Zone; refusal: AddRefusal | null } {
  const zone = resolveZone(card, requested);
  if (!isPlayable(card)) return { zone, refusal: { reason: "notPlayable" } };
  if (requested === "extra" && !card.extra) return { zone, refusal: { reason: "wrongZone", zone: "extra" } };
  const max = maxCopies(card);
  const counts = countCopies(deck, card.passcode);
  if (!moving) {
    if (max === 0) return { zone, refusal: { reason: "banned" } };
    if (counts.total >= max) return { zone, refusal: { reason: "copies", max, counts } };
  }
  if (deck[zone].length >= ZONE_MAX[zone])
    return { zone, refusal: { reason: "zoneFull", zone, max: ZONE_MAX[zone] } };
  return { zone, refusal: null };
}

/** Every problem in the Advanced format, as the core lists them (sizes, then card by card). */
export function validateDeck(deck: DeckLists, cards: CardMap): DeckIssue[] {
  const out: DeckIssue[] = [];
  if (deck.main.length < LIMITS.mainMin)
    out.push({ kind: "mainTooSmall", count: deck.main.length, min: LIMITS.mainMin });
  if (deck.main.length > LIMITS.mainMax)
    out.push({ kind: "mainTooLarge", count: deck.main.length, max: LIMITS.mainMax });
  if (deck.extra.length > LIMITS.extraMax)
    out.push({ kind: "extraTooLarge", count: deck.extra.length, max: LIMITS.extraMax });
  if (deck.side.length > LIMITS.sideMax)
    out.push({ kind: "sideTooLarge", count: deck.side.length, max: LIMITS.sideMax });
  for (const passcode of new Set(allCopies(deck))) {
    const info = cards.get(passcode);
    if (!info) {
      out.push({ kind: "unknownCard", passcode });
      continue;
    }
    const max = maxCopies(info.card);
    const count = countCopies(deck, passcode).total;
    if (max === 0) out.push({ kind: "banned", passcode });
    else if (count > max) out.push({ kind: "tooManyCopies", passcode, count, max });
  }
  for (const passcode of new Set(deck.main))
    if (cards.get(passcode)?.card.extra) out.push({ kind: "extraInMain", passcode });
  for (const passcode of new Set(deck.extra)) {
    const info = cards.get(passcode);
    if (info && !info.card.extra) out.push({ kind: "mainInExtra", passcode });
  }
  return out;
}

/** Owned copies are given to the Main Deck, then the Extra, then the Side, in display order. */
export function allocateOwnership(deck: DeckLists, cards: CardMap) {
  const left = new Map<number, number>();
  const mark = (zone: number[]) =>
    zone.map((p) => {
      if (!left.has(p)) left.set(p, cards.get(p)?.owned ?? 0);
      const n = left.get(p) ?? 0;
      if (n > 0) {
        left.set(p, n - 1);
        return true;
      }
      return false;
    });
  const owned = { main: mark(deck.main), extra: mark(deck.extra), side: mark(deck.side) };
  const missing = new Map<number, number>();
  for (const zone of ZONES)
    deck[zone].forEach((p, i) => {
      if (!owned[zone][i]) missing.set(p, (missing.get(p) ?? 0) + 1);
    });
  const total = allCopies(deck).length;
  const missingCount = [...missing.values()].reduce((a, b) => a + b, 0);
  const missingValueCents = [...missing].reduce((a, [p, n]) => a + n * (cards.get(p)?.priceCents ?? 0), 0);
  return { owned, missing, ownedCount: total - missingCount, total, missingCount, missingValueCents };
}

/** Σ, over every copy, of its cheapest printing's trend. */
export const valueCents = (deck: DeckLists, cards: CardMap) =>
  allCopies(deck).reduce((sum, p) => sum + (cards.get(p)?.priceCents ?? 0), 0);

/** The Genesys check: points against the cap, forbidden cards, the costliest cards. */
export function genesysReport(deck: DeckLists, cards: CardMap, cap = 100) {
  const all = allCopies(deck);
  let points = 0;
  const forbidden = new Map<number, number>();
  const byCard = new Map<number, number>();
  for (const p of all) {
    const info = cards.get(p);
    if (!info) continue;
    if (forbiddenInGenesys(info.card)) {
      forbidden.set(p, (forbidden.get(p) ?? 0) + 1);
      continue;
    }
    points += info.card.genesysPoints;
    if (info.card.genesysPoints) byCard.set(p, (byCard.get(p) ?? 0) + info.card.genesysPoints);
  }
  const top = [...byCard]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 5)
    .map(([passcode, pts]) => ({ passcode, pts, copies: all.filter((x) => x === passcode).length }));
  const copyIssues = [...new Set(all)].filter((p) => all.filter((x) => x === p).length > LIMITS.copies);
  const forbiddenCount = [...forbidden.values()].reduce((a, b) => a + b, 0);
  return {
    points,
    cap,
    over: Math.max(0, points - cap),
    forbidden,
    forbiddenCount,
    top,
    copyIssues,
    legal: points <= cap && forbidden.size === 0 && copyIssues.length === 0,
  };
}

const FRAME_ORDER = [
  "NORMAL",
  "EFFECT",
  "RITUAL",
  "PENDULUM",
  "FUSION",
  "SYNCHRO",
  "XYZ",
  "LINK",
  "SPELL",
  "TRAP",
  "TOKEN",
  "SKILL",
] as const;

/** « Trier » : monsters, then spells, then traps (by frame), then by level (high first), then name. */
export function sortZone(list: number[], cards: CardMap): number[] {
  const key = (p: number) => cards.get(p)?.card;
  return [...list].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1) || a - b;
    const group = (c: Card) => (c.frame === "SPELL" ? 1 : c.frame === "TRAP" ? 2 : 0);
    return (
      group(x) - group(y) ||
      FRAME_ORDER.indexOf(x.frame as (typeof FRAME_ORDER)[number]) -
        FRAME_ORDER.indexOf(y.frame as (typeof FRAME_ORDER)[number]) ||
      (y.level ?? -1) - (x.level ?? -1) ||
      x.name.localeCompare(y.name) ||
      a - b
    );
  });
}

/** Monsters / spells / traps, or the Extra Deck by frame. */
export function zoneBreakdown(list: number[], cards: CardMap) {
  const counts = { monsters: 0, spells: 0, traps: 0, FUSION: 0, SYNCHRO: 0, XYZ: 0, LINK: 0 };
  for (const p of list) {
    const card = cards.get(p)?.card;
    if (!card) continue;
    if (card.frame === "SPELL") counts.spells += 1;
    else if (card.frame === "TRAP") counts.traps += 1;
    else counts.monsters += 1;
    if (card.frame === "FUSION" || card.frame === "SYNCHRO" || card.frame === "XYZ" || card.frame === "LINK")
      counts[card.frame] += 1;
  }
  return counts;
}

/** The zone a « S » sends a copy to: Main ↔ Side, and an Extra Deck card Extra ↔ Side. */
export const otherZone = (card: Card, zone: Zone): Zone =>
  zone === "side" ? (card.extra ? "extra" : "main") : "side";

/** A zone's cards, each once, in the order they first appear, with their quantity (the list view). */
export function groupCopies(list: readonly number[]): [passcode: number, quantity: number][] {
  const counts = new Map<number, number>();
  for (const passcode of list) counts.set(passcode, (counts.get(passcode) ?? 0) + 1);
  return [...counts];
}

/**
 * The list view's reordering: every copy of `passcode` moved `by` cards up (negative) or down,
 * cards counted once. The zone comes back with each card's copies together.
 */
export function moveGroup(list: readonly number[], passcode: number, by: number): number[] {
  const groups = groupCopies(list);
  const from = groups.findIndex(([p]) => p === passcode);
  const [group] = from < 0 ? [] : groups.splice(from, 1);
  if (!group) return [...list];
  groups.splice(Math.max(0, Math.min(groups.length, from + by)), 0, group);
  return groups.flatMap(([p, n]) => Array<number>(n).fill(p));
}
