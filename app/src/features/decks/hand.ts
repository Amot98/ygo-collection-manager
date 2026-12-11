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
