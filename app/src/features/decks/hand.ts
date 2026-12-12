/**
 * The opening hand: how likely a hand of 5 (going first) or 6 (going second) holds at least so many
 * cards of each group the player names — starters, hand traps. Exact hypergeometric odds over the
 * Main Deck as it is in the editor; a card belongs to one group at most, so groups are disjoint.
 *
 * The groups are saved with the deck (`handGroups`); going first or second is a way of reading
 * them, kept in this window's storage for every deck, like the panel's width.
 */
import type { HandGroup } from "@/bindings";

export const HAND_SIZES = [5, 6] as const;
export type HandSize = (typeof HAND_SIZES)[number];
/** As the core refuses beyond them (`crates/ygo-core/src/decks`). */
export const MAX_GROUPS = 4;
export const MAX_MIN = 3;
export const GROUP_NAME_MAX = 40;

/** n choose k, exact as long as it stays under 2^53 (C(60, 6) is about 5·10^7). */
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const m = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= m; i++) result = (result * (n - m + i)) / i;
  return Math.round(result);
}

/**
 * The probability that a hand of `draw` cards from a deck of `deckSize` holds, for every group, at
 * least `min` of its `copies`. Groups are disjoint; the rest of the deck is everything else. A deck
 * smaller than the hand draws it whole. `null` for an empty deck.
 */
export function handOdds(
  deckSize: number,
  draw: number,
  groups: readonly { copies: number; min: number }[],
): number | null {
  if (deckSize <= 0) return null;
  const hand = Math.min(draw, deckSize);
  const inGroups = groups.reduce((sum, g) => sum + g.copies, 0);
  const rest = deckSize - inGroups;
  if (rest < 0) throw new Error("groups hold more cards than the deck");
  const total = choose(deckSize, hand);
  // Every way of taking k_i ≥ min_i from each group, the remaining cards from the rest.
  const ways = (index: number, left: number): number => {
    const group = groups[index];
    if (!group) return choose(rest, left);
    const { copies, min } = group;
    let sum = 0;
    for (let k = Math.max(0, min); k <= Math.min(copies, left); k++) {
      sum += choose(copies, k) * ways(index + 1, left - k);
    }
    return sum;
  };
  return ways(0, hand) / total;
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
  const groups = handGroups.map((group) => {
    const copies = groupCopies(group, main);
    return { group, copies, odds: handOdds(mainZone.length, size, [{ copies, min: group.min }]) };
  });
  const together =
    groups.length >= 2
      ? handOdds(
          mainZone.length,
          size,
          groups.map(({ copies, group }) => ({ copies, min: group.min })),
        )
      : null;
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

/** How many cards of each group a hand holds, and whether it reaches the group's minimum. */
export function handGroupsIn(hand: readonly number[], groups: readonly HandGroup[]) {
  return groups.map((group) => {
    const cards = new Set(group.cards);
    const drawn = hand.filter((passcode) => cards.has(passcode)).length;
    return { group, drawn, met: drawn >= group.min };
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
 * least one copy beside its exact odds; the same for each group (its minimum) and all of them at
 * once. Cards by share drawn, most first. */
export function simulationReport(
  simulation: Simulation,
  handGroups: readonly HandGroup[],
  mainZone: readonly number[],
) {
  const { size, count, deckSize, hands } = simulation;
  const main = copiesIn(mainZone);
  const cardHits = new Map<number, number>();
  const groupHits = handGroups.map(() => 0);
  let togetherHits = 0;
  const groupOf = new Map<number, number>();
  handGroups.forEach((group, index) => {
    for (const passcode of group.cards) groupOf.set(passcode, index);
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
      const group = groupOf.get(card);
      if (group !== undefined) drawn[group] = (drawn[group] ?? 0) + 1;
    }
    let all = true;
    handGroups.forEach((group, index) => {
      if ((drawn[index] ?? 0) >= group.min) groupHits[index] = (groupHits[index] ?? 0) + 1;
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
      exact: handOdds(deckSize, size, [{ copies, min: 1 }]),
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
