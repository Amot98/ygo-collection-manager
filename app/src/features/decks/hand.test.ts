import { describe, expect, it } from "vitest";
import {
  choose,
  handGroupsIn,
  handOdds,
  handReport,
  shuffle,
  simulateHands,
  simulationReport,
} from "@/features/decks/hand";

describe("choose", () => {
  it("counts combinations", () => {
    expect(choose(5, 0)).toBe(1);
    expect(choose(5, 2)).toBe(10);
    expect(choose(40, 5)).toBe(658_008);
    expect(choose(60, 6)).toBe(50_063_860);
    expect(choose(3, 4)).toBe(0);
  });
});

/** A Main Deck of `size` cards: `copies` of each passcode given, the rest of passcode 1. */
function deck(size: number, copies: Record<number, number>): number[] {
  const named = Object.entries(copies).flatMap(([p, n]) => Array<number>(n).fill(Number(p)));
  return [...Array<number>(size - named.length).fill(1), ...named];
}
const atLeast = (cards: number[], count: number) => ({ cards, bound: "atLeast" as const, count });
const atMost = (cards: number[], count: number) => ({ cards, bound: "atMost" as const, count });
const exactly = (cards: number[], count: number) => ({ cards, bound: "exactly" as const, count });

describe("handOdds", () => {
  it("gives the classic odds of opening a 3-of in 40 cards", () => {
    // 1 − C(37,5)/C(40,5)
    const main = deck(40, { 7: 3 });
    expect(handOdds(main, 5, [atLeast([7], 1)])).toBeCloseTo(1 - 435_897 / 658_008, 10);
    expect(handOdds(main, 5, [atLeast([7], 1)])).toBeCloseTo(0.3376, 4);
    expect(handOdds(main, 6, [atLeast([7], 1)])).toBeCloseTo(1 - 2_324_784 / 3_838_380, 10);
  });

  it("counts at least two copies", () => {
    // (C(3,2)·C(37,3) + C(3,3)·C(37,2)) / C(40,5)
    expect(handOdds(deck(40, { 7: 3 }), 5, [atLeast([7], 2)])).toBeCloseTo((3 * 7_770 + 666) / 658_008, 10);
  });

  it("counts at most so many copies as the rest of at least one more", () => {
    const main = deck(40, { 7: 3, 8: 6 });
    for (const count of [0, 1, 2]) {
      const most = handOdds(main, 5, [atMost([7, 8], count)]) ?? Number.NaN;
      const more = handOdds(main, 5, [atLeast([7, 8], count + 1)]) ?? Number.NaN;
      expect(most + more).toBeCloseTo(1, 12);
    }
    // None of 9 cards: C(31,5)/C(40,5).
    expect(handOdds(main, 5, [atMost([7, 8], 0)])).toBeCloseTo(choose(31, 5) / choose(40, 5), 12);
  });

  it("counts exactly so many copies as at least that many but not one more", () => {
    const main = deck(40, { 7: 3 });
    for (const count of [1, 2, 3]) {
      const least = handOdds(main, 6, [atLeast([7], count)]) ?? Number.NaN;
      const more = count < 3 ? (handOdds(main, 6, [atLeast([7], count + 1)]) ?? Number.NaN) : 0;
      expect(handOdds(main, 6, [exactly([7], count)])).toBeCloseTo(least - more, 12);
    }
    // One 3-of exactly once in 6: 3·C(37,5)/C(40,6).
    expect(handOdds(main, 6, [exactly([7], 1)])).toBeCloseTo((3 * choose(37, 5)) / choose(40, 6), 12);
    // Exactly one of a shared card's two groups' worth: the 8 counts for both.
    const shared = deck(40, { 7: 3, 8: 3 });
    expect(handOdds(shared, 5, [exactly([7, 8], 1), exactly([8], 1)])).toBeCloseTo(
      (3 * choose(34, 4)) / choose(40, 5),
      12,
    );
  });

  it("is 0 when the group cannot reach its minimum, 1 for no condition", () => {
    expect(handOdds(deck(40, { 7: 1 }), 5, [atLeast([7], 2)])).toBe(0);
    expect(handOdds(deck(40, {}), 5, [atLeast([7], 1)])).toBe(0);
    expect(handOdds(deck(40, { 7: 3 }), 5, [atMost([7], 3)])).toBe(1);
    expect(handOdds(deck(40, {}), 5, [])).toBe(1);
  });

  it("combines disjoint groups exactly", () => {
    const main = deck(40, { 7: 9, 8: 9 });
    const both = handOdds(main, 5, [atLeast([7], 1), atLeast([8], 1)]) ?? Number.NaN;
    // Inclusion–exclusion: P(A ∩ B) = 1 − P(¬A) − P(¬B) + P(¬A ∩ ¬B).
    const none = (k: number) => choose(40 - k, 5) / choose(40, 5);
    expect(both).toBeCloseTo(1 - 2 * none(9) + none(18), 12);
    expect(both).toBeLessThan(handOdds(main, 5, [atLeast([7], 1)]) ?? Number.NaN);
  });

  it("counts a card shared by two groups for each of them", () => {
    const main = deck(40, { 7: 3, 8: 3, 9: 3 });
    // Starters 7 and 8, extenders 8 and 9: a hand with an 8 alone meets both.
    const shared = handOdds(main, 5, [atLeast([7, 8], 1), atLeast([8, 9], 1)]) ?? Number.NaN;
    // P(7 or 8) and P(8 or 9) = 1 − P(no 7, no 8) − P(no 8, no 9) + P(no 7, no 8, no 9).
    const without = (k: number) => choose(40 - k, 5) / choose(40, 5);
    expect(shared).toBeCloseTo(1 - 2 * without(6) + without(9), 12);
    // The same group twice is that group.
    expect(handOdds(main, 5, [atLeast([7], 1), atLeast([7], 1)])).toBeCloseTo(
      handOdds(main, 5, [atLeast([7], 1)]) ?? Number.NaN,
      12,
    );
    // A starter, but no more than one brick, the brick being one of the starters.
    const odds = handOdds(main, 5, [atLeast([7, 8], 1), atMost([8], 0)]) ?? Number.NaN;
    expect(odds).toBeCloseTo(without(3) - without(6), 12);
  });

  it("draws a deck smaller than the hand whole, and has nothing to say about an empty one", () => {
    expect(handOdds([7, 7, 1], 5, [atLeast([7], 2)])).toBe(1);
    expect(handOdds([7, 7, 1], 5, [atMost([7], 1)])).toBe(0);
    expect(handOdds([], 5, [atLeast([7], 1)])).toBeNull();
  });
});

describe("handReport", () => {
  it("counts the copies the Main Deck holds, ignoring cards that left it", () => {
    const main = [...Array(37).fill(1), 7, 7, 7];
    const report = handReport(
      5,
      [
        { name: "Starters", ...atLeast([7, 99], 1) },
        { name: "Rest", ...atLeast([1], 1) },
      ],
      main,
    );
    const [starters, rest] = report.groups;
    expect(starters?.copies).toBe(3);
    expect(starters?.odds).toBeCloseTo(0.3376, 4);
    expect(rest?.copies).toBe(37);
    expect(report.together).not.toBeNull();
  });

  it("has no combined odds for one group", () => {
    const report = handReport(6, [{ name: "A", ...atLeast([1], 1) }], [1, 2]);
    expect(report.together).toBeNull();
  });
});

/** A small seeded generator (mulberry32), so that simulations repeat. */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

describe("shuffle", () => {
  it("keeps every copy and leaves the deck it was given alone", () => {
    const main = [1, 1, 1, 2, 2, 3, 4, 5, 6, 7];
    const deck = shuffle(main, seeded(1));
    expect([...deck].sort()).toEqual([...main].sort());
    expect(main).toEqual([1, 1, 1, 2, 2, 3, 4, 5, 6, 7]);
  });
});

describe("handGroupsIn", () => {
  it("counts each group's cards in a hand against its condition", () => {
    const groups = [
      { name: "A", ...atLeast([1, 2], 2) },
      { name: "B", ...atLeast([3], 1) },
      { name: "C", ...atMost([2, 9], 1) },
      { name: "D", ...exactly([9], 3) },
      { name: "E", ...exactly([1, 2], 1) },
    ];
    const [a, b, c, d, e] = handGroupsIn([1, 2, 9, 9, 9], groups);
    expect(d).toMatchObject({ drawn: 3, met: true });
    expect(e).toMatchObject({ drawn: 2, met: false });
    expect(a).toMatchObject({ drawn: 2, met: true });
    expect(b).toMatchObject({ drawn: 0, met: false });
    expect(c).toMatchObject({ drawn: 4, met: false });
  });
});

describe("simulateHands", () => {
  it("draws hands of the size asked, from the deck's copies only", () => {
    const main = [...Array(37).fill(1), 7, 7, 7];
    const simulation = simulateHands(main, 6, 200, seeded(2));
    expect(simulation.hands).toHaveLength(1200);
    for (let h = 0; h < 200; h++) {
      const hand = Array.from(simulation.hands.slice(h * 6, h * 6 + 6));
      expect(hand.filter((c) => c === 7).length).toBeLessThanOrEqual(3);
      expect(hand.every((c) => c === 1 || c === 7)).toBe(true);
    }
  });

  it("draws a deck smaller than the hand whole", () => {
    const report = simulationReport(simulateHands([1, 2, 3], 5, 10, seeded(3)), [], [1, 2, 3]);
    expect(report.cards.map((c) => c.simulated)).toEqual([1, 1, 1]);
  });

  it("comes close to the exact odds over 10 000 hands", () => {
    const main = [...Array(34).fill(1), 7, 7, 7, 8, 8, 8];
    const groups = [
      { name: "A", ...atLeast([7], 1) },
      { name: "B", ...atLeast([7, 8], 1) },
      { name: "C", ...atMost([8], 0) },
    ];
    const report = simulationReport(simulateHands(main, 5, 10_000, seeded(4)), groups, main);
    expect(report.together).not.toBeNull();
    for (const row of [...report.groups, ...(report.together ? [report.together] : [])]) {
      expect(Math.abs(row.simulated - (row.exact ?? Number.NaN))).toBeLessThan(0.02);
    }
    const sevens = report.cards.find((c) => c.passcode === 7);
    expect(sevens?.exact).toBeCloseTo(0.3376, 4);
    expect(Math.abs((sevens?.simulated ?? 0) - 0.3376)).toBeLessThan(0.02);
    // The 1s fill most hands: drawn first.
    expect(report.cards[0]?.passcode).toBe(1);
  });

  it("counts groups changed after the simulation without drawing again", () => {
    const main = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5];
    const simulation = simulateHands(main, 5, 50, seeded(5));
    const none = simulationReport(simulation, [], main);
    expect(none.together).toBeNull();
    const all = simulationReport(simulation, [{ name: "All", ...atLeast([1, 2, 3, 4, 5], 3) }], main);
    expect(all.groups[0]?.simulated).toBe(1);
  });
});
