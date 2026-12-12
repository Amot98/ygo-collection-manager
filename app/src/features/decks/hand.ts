/**
 * The opening hand: how likely a hand of 5 (going first) or 6 (going second) holds at least,
 * exactly or at most so many cards of each group the player names — starters, hand traps, bricks. Exact
 * multivariate hypergeometric odds over the Main Deck as it is in the editor; a card may be in
 * several groups, and then counts for each of them.
 *
 * The groups are saved with the deck (`handGroups`); going first or second is a way of reading
 * them, kept in this window's storage for every deck, like the panel's width.
 */
import type { TFunction } from "i18next";
import type { HandBound, HandGroup } from "@/bindings";

export const HAND_SIZES = [5, 6] as const;
export type HandSize = (typeof HAND_SIZES)[number];
/** As the core refuses beyond them (`crates/ygo-core/src/decks`). */
export const MAX_GROUPS = 4;
/** A hand holds 6 cards at most: no group can ask for more. */
export const MAX_COUNT = 6;
export const GROUP_NAME_MAX = 40;

/** What a group asks of a hand: at least or at most 1 to 6 of its cards, or exactly 0 to 6. */
export type HandCondition = Pick<HandGroup, "bound" | "count">;

/** The bounds a group may set, in the order they are offered. */
export const BOUNDS: readonly HandBound[] = ["atLeast", "exactly", "atMost"];

/** The counts a bound accepts: « strictement 0 » is « aucune »; « au plus 0 » would say the same. */
export const countRange = (bound: HandBound) => ({ min: bound === "exactly" ? 0 : 1, max: MAX_COUNT });

/** Whether a count is one the bound accepts. */
export const allows = (bound: HandBound, count: number) => {
  const { min, max } = countRange(bound);
  return Number.isInteger(count) && count >= min && count <= max;
};

/** Another bound, the count kept when it accepts it, else brought to the nearest it does. */
export const withBound = (bound: HandBound, count: number): HandCondition => {
  const { min, max } = countRange(bound);
  return { bound, count: Math.min(max, Math.max(min, count)) };
};

/** « au moins 2 », « strictement 1 », « au plus 1 », « aucune ». */
export const conditionLabel = (t: TFunction, { bound, count }: HandCondition): string =>
  bound !== "atLeast" && count === 0 ? t("decks.hand.none") : t(`decks.hand.${bound}`, { count });

/** Whether `drawn` cards of a group meet its condition. */
export const meets = (drawn: number, { bound, count }: HandCondition) =>
  bound === "atLeast" ? drawn >= count : bound === "exactly" ? drawn === count : drawn <= count;

/** n choose k, exact as long as it stays under 2^53 (C(60, 6) is about 5·10^7). */
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const m = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= m; i++) result = (result * (n - m + i)) / i;
  return Math.round(result);
}

/**
 * The probability that a hand of `draw` cards from the Main Deck `mainZone` meets every group's
 * condition. A card in several groups counts for each. A deck smaller than the hand draws it whole.
 * `null` for an empty deck.
 *
 * The deck splits into cells, one per set of groups a card belongs to (four groups: 15 cells and
 * the rest); every way of taking so many cards from each cell is counted once, its group totals
 * checked. A hand holds 6 cards at most, so there are a few thousand ways at worst.
 */
export function handOdds(
  mainZone: readonly number[],
  draw: number,
  groups: readonly Pick<HandGroup, "cards" | "bound" | "count">[],
): number | null {
  const deckSize = mainZone.length;
  if (deckSize <= 0) return null;
  const hand = Math.min(draw, deckSize);
  const members = groups.map((group) => new Set(group.cards));
  // Copies per cell, the cell named by the bits of its groups; 0 is the rest of the deck.
  const cells = new Map<number, number>();
  for (const passcode of mainZone) {
    const mask = members.reduce((m, cards, g) => (cards.has(passcode) ? m | (1 << g) : m), 0);
    cells.set(mask, (cells.get(mask) ?? 0) + 1);
  }
  const rest = cells.get(0) ?? 0;
  const grouped = [...cells.entries()].filter(([mask]) => mask !== 0);
  const drawn = groups.map(() => 0);
  const ways = (index: number, left: number): number => {
    const cell = grouped[index];
    if (!cell) return groups.every((group, g) => meets(drawn[g] ?? 0, group)) ? choose(rest, left) : 0;
    const [mask, copies] = cell;
    let sum = 0;
    for (let k = 0; k <= Math.min(copies, left); k++) {
      groups.forEach((_, g) => {
        if (mask & (1 << g)) drawn[g] = (drawn[g] ?? 0) + k;
      });
      sum += choose(copies, k) * ways(index + 1, left - k);
      groups.forEach((_, g) => {
        if (mask & (1 << g)) drawn[g] = (drawn[g] ?? 0) - k;
      });
    }
    return sum;
  };
  return ways(0, hand) / choose(deckSize, hand);
}

/** Copies of each passcode in a zone. */
export function copiesIn(zone: readonly number[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const passcode of zone) counts.set(passcode, (counts.get(passcode) ?? 0) + 1);
  return counts;
}

/** A group's copies in the Main Deck. */
export const groupCopies = (group: HandGroup, main: ReadonlyMap<number, number>) =>
  group.cards.reduce((sum, passcode) => sum + (main.get(passcode) ?? 0), 0);

/** Each group's odds alone, and all of them together (`null` below two groups). */
export function handReport(size: HandSize, handGroups: readonly HandGroup[], mainZone: readonly number[]) {
  const main = copiesIn(mainZone);
  const groups = handGroups.map((group) => ({
    group,
    copies: groupCopies(group, main),
    odds: handOdds(mainZone, size, [group]),
  }));
  const together = groups.length >= 2 ? handOdds(mainZone, size, handGroups) : null;
  return { deckSize: mainZone.length, groups, together };
}

// ── going first or second ────────────────────────────────────────────────────────────────────

const SIZE_KEY = "ygo.deckHand.size";

export function readHandSize(): HandSize {
  try {
    return localStorage.getItem(SIZE_KEY) === "6" ? 6 : 5;
  } catch {
    return 5;
  }
}

export function writeHandSize(size: HandSize) {
  try {
    localStorage.setItem(SIZE_KEY, String(size));
  } catch {
    // Storage refused: the choice still applies until the window closes.
  }
}

// ── drawing at random ────────────────────────────────────────────────────────────────────────

/** A number in [0, 1), as `Math.random` gives; tests pass a seeded one. */
export type Random = () => number;

/** The hand every draw starts from; one more card is drawn going second. */
export const DRAW_SIZE = 5;

/** The Main Deck in a random order (Fisher–Yates): the hand is its top cards, the next draw the
 * card after them. */
export function shuffle(zone: readonly number[], random: Random = Math.random): number[] {
  const deck = [...zone];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j] as number, deck[i] as number];
  }
  return deck;
}

/** How many cards of each group a hand holds, and whether that meets the group's condition. */
export function handGroupsIn(hand: readonly number[], groups: readonly HandGroup[]) {
  return groups.map((group) => {
    const cards = new Set(group.cards);
    const drawn = hand.filter((passcode) => cards.has(passcode)).length;
    return { group, drawn, met: meets(drawn, group) };
  });
}

/** The numbers of hands the player can simulate at once. 10 000 hands of 6 take a few
 * milliseconds and put the simulated odds within about a point of the exact ones; more would
 * only cost time. */
export const SIMULATION_COUNTS = [10, 50, 100, 500, 1000, 10_000] as const;
export type SimulationCount = (typeof SIMULATION_COUNTS)[number];

/** Simulated hands, kept whole so that a change of groups is counted again without drawing
 * them again: `hands[i * size + k]` is the k-th card of the i-th hand. */
export type Simulation = { size: HandSize; count: number; deckSize: number; hands: Float64Array };

/** `count` independent hands of `size` cards from the Main Deck (a deck smaller than the hand is
 * drawn whole). Each hand is a partial Fisher–Yates over one working copy of the deck: drawing the
 * top `size` cards of any order of the deck, shuffled again, is a uniform draw. */
export function simulateHands(
  zone: readonly number[],
  size: HandSize,
  count: number,
  random: Random = Math.random,
): Simulation {
  const deck = [...zone];
  const n = deck.length;
  const hand = Math.min(size, n);
  const hands = new Float64Array(count * size).fill(Number.NaN);
  for (let h = 0; h < count; h++) {
    for (let k = 0; k < hand; k++) {
      const j = k + Math.floor(random() * (n - k));
      const card = deck[j] as number;
      deck[j] = deck[k] as number;
      deck[k] = card;
      hands[h * size + k] = card;
    }
  }
  return { size, count, deckSize: n, hands };
}

/** What the simulated hands held: for each card of the Main Deck, the share of hands with at
 * least one copy beside its exact odds; the same for each group (its condition) and all of them at
 * once. Cards by share drawn, most first. */
export function simulationReport(
  simulation: Simulation,
  handGroups: readonly HandGroup[],
  mainZone: readonly number[],
) {
  const { size, count, hands } = simulation;
  const main = copiesIn(mainZone);
  const cardHits = new Map<number, number>();
  const groupHits = handGroups.map(() => 0);
  let togetherHits = 0;
  // The groups each card counts for (several, when groups share it).
  const groupsOf = new Map<number, number[]>();
  handGroups.forEach((group, index) => {
    for (const passcode of group.cards) groupsOf.set(passcode, [...(groupsOf.get(passcode) ?? []), index]);
  });
  const seen = new Set<number>();
  const drawn = handGroups.map(() => 0);
  for (let h = 0; h < count; h++) {
    seen.clear();
    drawn.fill(0);
    for (let k = 0; k < size; k++) {
      const card = hands[h * size + k] as number;
      if (Number.isNaN(card)) break;
      if (!seen.has(card)) {
        seen.add(card);
        cardHits.set(card, (cardHits.get(card) ?? 0) + 1);
      }
      for (const group of groupsOf.get(card) ?? []) drawn[group] = (drawn[group] ?? 0) + 1;
    }
    let all = true;
    handGroups.forEach((group, index) => {
      if (meets(drawn[index] ?? 0, group)) groupHits[index] = (groupHits[index] ?? 0) + 1;
      else all = false;
    });
    if (all) togetherHits++;
  }
  const share = (hits: number) => (count === 0 ? 0 : hits / count);
  const cards = [...main.entries()]
    .map(([passcode, copies]) => ({
      passcode,
      copies,
      simulated: share(cardHits.get(passcode) ?? 0),
      exact: handOdds(mainZone, size, [{ cards: [passcode], bound: "atLeast", count: 1 }]),
    }))
    .sort((a, b) => b.simulated - a.simulated || b.copies - a.copies);
  const exact = handReport(size, handGroups, mainZone);
  const groups = exact.groups.map(({ group, copies, odds }, index) => ({
    group,
    copies,
    simulated: share(groupHits[index] ?? 0),
    exact: odds,
  }));
  const together = handGroups.length >= 2 ? { simulated: share(togetherHits), exact: exact.together } : null;
  return { size, count, cards, groups, together };
}
