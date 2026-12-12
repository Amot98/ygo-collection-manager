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

describe("handOdds", () => {
  it("gives the classic odds of opening a 3-of in 40 cards", () => {
    // 1 − C(37,5)/C(40,5)
    expect(handOdds(40, 5, [{ copies: 3, min: 1 }])).toBeCloseTo(1 - 435_897 / 658_008, 10);
    expect(handOdds(40, 5, [{ copies: 3, min: 1 }])).toBeCloseTo(0.3376, 4);
    expect(handOdds(40, 6, [{ copies: 3, min: 1 }])).toBeCloseTo(1 - 2_324_784 / 3_838_380, 10);
  });

  it("counts at least two copies", () => {
    // (C(3,2)·C(37,3) + C(3,3)·C(37,2)) / C(40,5)
    expect(handOdds(40, 5, [{ copies: 3, min: 2 }])).toBeCloseTo((3 * 7_770 + 666) / 658_008, 10);
  });

  it("is 0 when the group cannot reach its minimum, 1 for no condition", () => {
    expect(handOdds(40, 5, [{ copies: 1, min: 2 }])).toBe(0);
    expect(handOdds(40, 5, [{ copies: 0, min: 1 }])).toBe(0);
    expect(handOdds(40, 5, [])).toBe(1);
  });

  it("combines disjoint groups exactly", () => {
    const a = { copies: 9, min: 1 };
    const b = { copies: 9, min: 1 };
    const both = handOdds(40, 5, [a, b]) ?? Number.NaN;
    // Inclusion–exclusion: P(A ∩ B) = 1 − P(¬A) − P(¬B) + P(¬A ∩ ¬B).
    const none = (k: number) => choose(40 - k, 5) / choose(40, 5);
    expect(both).toBeCloseTo(1 - 2 * none(9) + none(18), 12);
    expect(both).toBeLessThan(handOdds(40, 5, [a]) ?? Number.NaN);
  });

  it("draws a deck smaller than the hand whole, and has nothing to say about an empty one", () => {
    expect(handOdds(3, 5, [{ copies: 2, min: 2 }])).toBe(1);
    expect(handOdds(0, 5, [{ copies: 0, min: 1 }])).toBeNull();
  });
});

describe("handReport", () => {
  it("counts the copies the Main Deck holds, ignoring cards that left it", () => {
    const main = [...Array(37).fill(1), 7, 7, 7];
    const report = handReport(
      5,
      [
        { name: "Starters", cards: [7, 99], min: 1 },
        { name: "Rest", cards: [1], min: 1 },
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
    const report = handReport(6, [{ name: "A", cards: [1], min: 1 }], [1, 2]);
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
  it("counts each group's cards in a hand against its minimum", () => {
    const groups = [
      { name: "A", cards: [1, 2], min: 2 },
      { name: "B", cards: [3], min: 1 },
    ];
    const [a, b] = handGroupsIn([1, 2, 9, 9, 9], groups);
    expect(a).toMatchObject({ drawn: 2, met: true });
    expect(b).toMatchObject({ drawn: 0, met: false });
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
      { name: "A", cards: [7], min: 1 },
      { name: "B", cards: [8], min: 1 },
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
    const all = simulationReport(simulation, [{ name: "All", cards: [1, 2, 3, 4, 5], min: 3 }], main);
    expect(all.groups[0]?.simulated).toBe(1);
  });
});
