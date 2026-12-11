import { describe, expect, it } from "vitest";
import { choose, handOdds, handReport, parseSetup } from "@/features/decks/hand";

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
      {
        size: 5,
        groups: [
          { id: "a", name: "Starters", cards: [7, 99], min: 1 },
          { id: "b", name: "Rest", cards: [1], min: 1 },
        ],
      },
      main,
    );
    const [starters, rest] = report.groups;
    expect(starters?.copies).toBe(3);
    expect(starters?.odds).toBeCloseTo(0.3376, 4);
    expect(rest?.copies).toBe(37);
    expect(report.together).not.toBeNull();
  });

  it("has no combined odds for one group", () => {
    const report = handReport({ size: 6, groups: [{ id: "a", name: "A", cards: [1], min: 1 }] }, [1, 2]);
    expect(report.together).toBeNull();
  });
});

describe("parseSetup", () => {
  it("keeps what is valid and drops the rest", () => {
    expect(parseSetup(null)).toEqual({ size: 5, groups: [] });
    expect(
      parseSetup({
        size: 6,
        groups: [
          { id: "a", name: "A", cards: [1, 2, -3, "x"], min: 9 },
          { id: "b", name: "B", cards: [2, 4], min: 0 },
          { name: "no id" },
        ],
      }),
    ).toEqual({
      size: 6,
      groups: [
        { id: "a", name: "A", cards: [1, 2], min: 3 },
        { id: "b", name: "B", cards: [4], min: 1 },
      ],
    });
  });
});
