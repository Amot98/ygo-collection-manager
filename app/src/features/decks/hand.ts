/**
 * The opening hand: how likely a hand of 5 (going first) or 6 (going second) holds at least so many
 * cards of each group the player names — starters, hand traps. Exact hypergeometric odds over the
 * Main Deck as it is in the editor; a card belongs to one group at most, so groups are disjoint.
 *
 * The groups are a reading aid, not part of the deck: they live in this window's storage, by deck,
 * like the panel's width, and never reach the core.
 */

export const HAND_SIZES = [5, 6] as const;
export type HandSize = (typeof HAND_SIZES)[number];
export const MAX_GROUPS = 4;
export const MAX_MIN = 3;

export type HandGroup = { id: string; name: string; cards: number[]; min: number };
export type HandSetup = { size: HandSize; groups: HandGroup[] };

export const emptySetup = (): HandSetup => ({ size: 5, groups: [] });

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

/** A group's copies in the Main Deck: its cards that left the deck count for nothing. */
export const groupCopies = (group: HandGroup, main: ReadonlyMap<number, number>) =>
  group.cards.reduce((sum, passcode) => sum + (main.get(passcode) ?? 0), 0);

/** Each group's odds alone, and all of them together (`null` below two groups). */
export function handReport(setup: HandSetup, mainZone: readonly number[]) {
  const main = copiesIn(mainZone);
  const groups = setup.groups.map((group) => {
    const copies = groupCopies(group, main);
    return { group, copies, odds: handOdds(mainZone.length, setup.size, [{ copies, min: group.min }]) };
  });
  const together =
    groups.length >= 2
      ? handOdds(
          mainZone.length,
          setup.size,
          groups.map(({ copies, group }) => ({ copies, min: group.min })),
        )
      : null;
  return { deckSize: mainZone.length, groups, together };
}

// ── storage ──────────────────────────────────────────────────────────────────────────────────

const key = (deckId: string) => `ygo.deckHand.${deckId}`;

/** What the window kept for this deck; anything unreadable gives the empty setup. */
export function readSetup(deckId: string | null): HandSetup {
  if (!deckId) return emptySetup();
  try {
    const raw = JSON.parse(localStorage.getItem(key(deckId)) ?? "null") as unknown;
    return parseSetup(raw);
  } catch {
    return emptySetup();
  }
}

export function writeSetup(deckId: string | null, setup: HandSetup) {
  if (!deckId) return;
  try {
    if (setup.groups.length === 0 && setup.size === 5) localStorage.removeItem(key(deckId));
    else localStorage.setItem(key(deckId), JSON.stringify(setup));
  } catch {
    // Storage refused: the groups still apply until the window closes.
  }
}

export function parseSetup(raw: unknown): HandSetup {
  if (!raw || typeof raw !== "object") return emptySetup();
  const value = raw as { size?: unknown; groups?: unknown };
  const size: HandSize = value.size === 6 ? 6 : 5;
  const groups: HandGroup[] = [];
  const seen = new Set<number>();
  for (const item of Array.isArray(value.groups) ? value.groups : []) {
    if (groups.length >= MAX_GROUPS || !item || typeof item !== "object") continue;
    const g = item as Partial<Record<keyof HandGroup, unknown>>;
    if (typeof g.id !== "string" || typeof g.name !== "string") continue;
    const cards = (Array.isArray(g.cards) ? g.cards : []).filter(
      (p): p is number => Number.isInteger(p) && (p as number) > 0 && !seen.has(p as number),
    );
    cards.forEach((p) => seen.add(p));
    const min = Number.isInteger(g.min) ? Math.min(MAX_MIN, Math.max(1, g.min as number)) : 1;
    groups.push({ id: g.id, name: g.name.slice(0, 40), cards, min });
  }
  return { size, groups };
}
