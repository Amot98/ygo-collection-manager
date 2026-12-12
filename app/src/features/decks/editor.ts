/**
 * The deck being edited: a name, three lists and the opening hand's groups, with its own undo
 * stack (adding, removing, moving, reordering, sorting, renaming, grouping). It starts empty at every opening of a deck and never
 * reaches the collection's history.
 */
import type { HandGroup } from "@/bindings";
import type { DeckLists, Zone } from "@/features/decks/rules";

/**
 * `cover`: the card illustrating the deck in the lists, one of its own; `null`: its first card.
 * `handGroups`: the opening hand's groups, of Main Deck cards only.
 */
export type Snapshot = { name: string; cover: number | null; lists: DeckLists; handGroups: HandGroup[] };
export type EditorState = { present: Snapshot; past: Snapshot[]; future: Snapshot[]; base: Snapshot };

/** How many steps Ctrl+Z can go back. */
const UNDO_DEPTH = 200;

export type EditorAction =
  | { type: "reset"; snapshot: Snapshot }
  | { type: "apply"; change: (current: Snapshot) => Snapshot }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "saved"; snapshot: Snapshot }
  | { type: "restore"; snapshot: Snapshot };

export const initialEditor = (snapshot: Snapshot): EditorState => ({
  present: snapshot,
  past: [],
  future: [],
  base: snapshot,
});

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "reset":
      return initialEditor(action.snapshot);
    case "apply": {
      const next = keepHandGroups(action.change(state.present));
      if (sameSnapshot(next, state.present)) return state;
      return { ...state, present: next, past: [...state.past, state.present].slice(-UNDO_DEPTH), future: [] };
    }
    case "undo": {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return {
        ...state,
        present: previous,
        past: state.past.slice(0, -1),
        future: [state.present, ...state.future],
      };
    }
    case "redo": {
      const [next, ...rest] = state.future;
      if (!next) return state;
      return { ...state, present: next, past: [...state.past, state.present], future: rest };
    }
    case "saved": {
      // What was sent may differ from the screen by the names' surrounding spaces only.
      const trimmed = (groups: HandGroup[]) => groups.map((g) => ({ ...g, name: g.name.trim() }));
      const same =
        sameLists(state.present.lists, action.snapshot.lists) &&
        state.present.name.trim() === action.snapshot.name &&
        state.present.cover === action.snapshot.cover &&
        sameHandGroups(trimmed(state.present.handGroups), action.snapshot.handGroups);
      return { ...state, base: action.snapshot, present: same ? action.snapshot : state.present };
    }
    case "restore":
      return { ...state, present: action.snapshot, past: [...state.past, state.present], future: [] };
  }
}

export const sameLists = (a: DeckLists, b: DeckLists) =>
  a.main.length === b.main.length &&
  a.extra.length === b.extra.length &&
  a.side.length === b.side.length &&
  a.main.every((p, i) => p === b.main[i]) &&
  a.extra.every((p, i) => p === b.extra[i]) &&
  a.side.every((p, i) => p === b.side[i]);

const sameNumbers = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((p, i) => p === b[i]);

export const sameHandGroups = (a: readonly HandGroup[], b: readonly HandGroup[]) =>
  a.length === b.length &&
  a.every((g, i) => {
    const other = b[i];
    return !!other && g.name === other.name &&
      g.bound === other.bound &&
      g.count === other.count &&
      sameNumbers(g.cards, other.cards);
  });

export const sameSnapshot = (a: Snapshot, b: Snapshot) =>
  a.name === b.name &&
  a.cover === b.cover &&
  sameLists(a.lists, b.lists) &&
  sameHandGroups(a.handGroups, b.handGroups);

/** A cover whose last copy left the deck is forgotten: the deck's first card stands in again. */
const keepCover = (s: Snapshot): Snapshot =>
  s.cover !== null && ![...s.lists.main, ...s.lists.extra, ...s.lists.side].includes(s.cover)
    ? { ...s, cover: null }
    : s;

/** A card whose last copy left the Main Deck leaves its group of the opening hand. */
const keepHandGroups = (s: Snapshot): Snapshot => {
  const main = new Set(s.lists.main);
  if (s.handGroups.every((g) => g.cards.every((p) => main.has(p)))) return s;
  return { ...s, handGroups: s.handGroups.map((g) => ({ ...g, cards: g.cards.filter((p) => main.has(p)) })) };
};

// ── changes ─────────────────────────────────────────────────────────────────────────────────

const withZone = (lists: DeckLists, zone: Zone, list: number[]): DeckLists => ({ ...lists, [zone]: list });

/** One copy of `passcode` at `index` of `zone` (the end by default). */
export const addCopy =
  (passcode: number, zone: Zone, index?: number) =>
  (s: Snapshot): Snapshot => {
    const list = [...s.lists[zone]];
    list.splice(index ?? list.length, 0, passcode);
    return { ...s, lists: withZone(s.lists, zone, list) };
  };

/** The copy at `index` of `zone`. */
export const removeAt =
  (zone: Zone, index: number) =>
  (s: Snapshot): Snapshot =>
    keepCover({
      ...s,
      lists: withZone(
        s.lists,
        zone,
        s.lists[zone].filter((_, i) => i !== index),
      ),
    });

/** Every copy of `passcode`, in every zone. */
export const removeAll =
  (passcode: number) =>
  (s: Snapshot): Snapshot =>
    keepCover({
      ...s,
      lists: {
        main: s.lists.main.filter((p) => p !== passcode),
        extra: s.lists.extra.filter((p) => p !== passcode),
        side: s.lists.side.filter((p) => p !== passcode),
      },
    });

/** The card illustrating the deck (`null`: back to its first card). */
export const setCover =
  (passcode: number | null) =>
  (s: Snapshot): Snapshot => ({ ...s, cover: passcode });

/** The copy at `fromIndex` of `from`, to `toIndex` of `to` (the end by default): a move between
 * zones or a reordering within one. `toIndex` counts positions before the copy is taken out. */
export const moveCopy =
  (from: Zone, fromIndex: number, to: Zone, toIndex?: number) =>
  (s: Snapshot): Snapshot => {
    const passcode = s.lists[from][fromIndex];
    if (passcode === undefined) return s;
    const source = s.lists[from].filter((_, i) => i !== fromIndex);
    const lists = withZone(s.lists, from, source);
    const target = [...lists[to]];
    let at = toIndex ?? target.length;
    if (from === to && toIndex !== undefined && toIndex > fromIndex) at -= 1;
    target.splice(Math.max(0, Math.min(at, target.length)), 0, passcode);
    return { ...s, lists: withZone(lists, to, target) };
  };

export const rename =
  (name: string) =>
  (s: Snapshot): Snapshot => ({ ...s, name });

export const replaceZone =
  (zone: Zone, list: number[]) =>
  (s: Snapshot): Snapshot =>
    keepCover({ ...s, lists: withZone(s.lists, zone, list) });

/** The opening hand's groups, replaced whole. */
export const setHandGroups =
  (handGroups: HandGroup[]) =>
  (s: Snapshot): Snapshot => ({ ...s, handGroups });
