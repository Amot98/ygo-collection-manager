import { describe, expect, it } from "vitest";
import {
  addCopy,
  editorReducer,
  initialEditor,
  moveCopy,
  removeAll,
  removeAt,
  rename,
  setCover,
  setHandGroups,
  type Snapshot,
} from "@/features/decks/editor";

const deck: Snapshot = {
  name: "Héritage",
  cover: null,
  lists: { main: [1, 2, 3], extra: [9], side: [] },
  handGroups: [],
};

describe("deck editor", () => {
  it("adds, removes, moves and reorders copies", () => {
    expect(addCopy(4, "main", 1)(deck).lists.main).toEqual([1, 4, 2, 3]);
    expect(removeAt("main", 0)(deck).lists.main).toEqual([2, 3]);
    expect(removeAll(1)(addCopy(1, "side")(deck)).lists).toEqual({ main: [2, 3], extra: [9], side: [] });
    // The cover goes with its last copy.
    const covered = setCover(9)(deck);
    expect(covered.cover).toBe(9);
    expect(removeAt("extra", 0)(covered).cover).toBeNull();
    expect(removeAt("main", 0)(covered).cover).toBe(9);
    expect(moveCopy("main", 0, "side")(deck).lists).toEqual({ main: [2, 3], extra: [9], side: [1] });
    expect(moveCopy("main", 0, "main", 3)(deck).lists.main).toEqual([2, 3, 1]);
    expect(moveCopy("main", 2, "main", 0)(deck).lists.main).toEqual([3, 1, 2]);
  });

  it("undoes and redoes, and knows when it differs from what was saved", () => {
    let state = initialEditor(deck);
    state = editorReducer(state, { type: "apply", change: addCopy(4, "main") });
    state = editorReducer(state, { type: "apply", change: rename("Nouveau") });
    expect(state.present.name).toBe("Nouveau");
    state = editorReducer(state, { type: "undo" });
    state = editorReducer(state, { type: "undo" });
    expect(state.present).toEqual(deck);
    expect(editorReducer(state, { type: "undo" })).toBe(state);
    state = editorReducer(state, { type: "redo" });
    expect(state.present.lists.main).toEqual([1, 2, 3, 4]);
    const same = editorReducer(state, { type: "apply", change: (s) => ({ ...s }) });
    expect(same).toBe(state);
  });

  it("takes a card out of its opening hand group when its last copy leaves the Main Deck", () => {
    let state = initialEditor({ ...deck, lists: { ...deck.lists, main: [1, 1, 2, 3] } });
    state = editorReducer(state, {
      type: "apply",
      change: setHandGroups([{ name: "Starters", bound: "atLeast", count: 1, cards: [1, 2] }]),
    });
    state = editorReducer(state, { type: "apply", change: removeAt("main", 0) });
    expect(state.present.handGroups[0]?.cards).toEqual([1, 2]);
    state = editorReducer(state, { type: "apply", change: moveCopy("main", 0, "side") });
    expect(state.present.handGroups[0]?.cards).toEqual([2]);
    // Undo brings the card and its group back together.
    state = editorReducer(state, { type: "undo" });
    expect(state.present.handGroups[0]?.cards).toEqual([1, 2]);
  });

  it("is not dirty after a save that only trimmed the groups' names", () => {
    let state = initialEditor(deck);
    state = editorReducer(state, {
      type: "apply",
      change: setHandGroups([{ name: " Starters ", bound: "atLeast", count: 2, cards: [1] }]),
    });
    const saved = { ...state.present, handGroups: [{ name: "Starters", bound: "atLeast" as const, count: 2, cards: [1] }] };
    state = editorReducer(state, { type: "saved", snapshot: saved });
    expect(state.present).toBe(saved);
  });
});
