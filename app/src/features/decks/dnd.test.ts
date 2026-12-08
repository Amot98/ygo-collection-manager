import { describe, expect, it } from "vitest";
import { makeRoom, type DropPreview } from "@/features/decks/dnd";

const preview = (over: Partial<DropPreview>): DropPreview => ({
  zone: "main",
  refusal: null,
  same: false,
  name: "Kuriboh",
  ...over,
});
const moves = (count: number, p: DropPreview | null) => Object.fromEntries(makeRoom(count, p).moves);

describe("makeRoom", () => {
  it("moves nothing without a drop, on a refused one, or where the card already is", () => {
    expect(makeRoom(5, null)).toEqual({ moves: new Map() });
    expect(moves(5, preview({ index: 2, refusal: { reason: "zoneFull", zone: "main", max: 60 } }))).toEqual({});
    expect(moves(5, preview({ index: 2, from: 2, same: true }))).toEqual({});
  });

  it("slides the tiles after the insertion one slot on for a card from elsewhere, leaving a gap", () => {
    expect(makeRoom(4, preview({ index: 2 }))).toEqual({
      moves: new Map([
        [2, 3],
        [3, 4],
      ]),
      gap: 2,
    });
    // At the end (the zone's empty space): nothing moves, the gap is after the last tile.
    expect(makeRoom(4, preview({}))).toEqual({ moves: new Map(), gap: 4 });
  });

  it("moves the dragged copy to where it lands within its zone, the tiles between towards it", () => {
    // Copy 1 dropped before copy 4: copies 2 and 3 slide back, copy 1 takes slot 3.
    expect(moves(5, preview({ index: 4, from: 1 }))).toEqual({ 1: 3, 2: 1, 3: 2 });
    // Copy 3 dropped before copy 1: copies 1 and 2 slide on, copy 3 takes slot 1.
    expect(moves(5, preview({ index: 1, from: 3 }))).toEqual({ 1: 2, 2: 3, 3: 1 });
    // To the end.
    expect(moves(3, preview({ from: 0 }))).toEqual({ 0: 2, 1: 0, 2: 1 });
  });
});
