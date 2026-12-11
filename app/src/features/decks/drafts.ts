/**
 * The unsaved changes of a deck, kept in `sessionStorage` while it is edited so that an accidental
 * reload loses nothing: proposed back when the deck is opened again.
 */
import type { Snapshot } from "@/features/decks/editor";

const key = (id: string | null) => `ygo.deck.draft.${id ?? "new"}`;

export function readDraft(id: string | null): Snapshot | null {
  try {
    const raw = sessionStorage.getItem(key(id));
    if (!raw) return null;
    const value = JSON.parse(raw) as Snapshot;
    const list = (v: unknown) => Array.isArray(v) && v.every((p) => Number.isInteger(p) && p > 0);
    if (value && value.cover === undefined) value.cover = null;
    // A draft from before the opening hand's groups has none.
    if (value && value.handGroups === undefined) value.handGroups = [];
    if (
      typeof value?.name !== "string" ||
      (value.cover !== null && !Number.isInteger(value.cover)) ||
      !list(value.lists?.main) ||
      !list(value.lists?.extra) ||
      !list(value.lists?.side) ||
      !Array.isArray(value.handGroups) ||
      !value.handGroups.every((g) => typeof g?.name === "string" && Number.isInteger(g.min) && list(g.cards))
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

export function writeDraft(id: string | null, snapshot: Snapshot) {
  try {
    sessionStorage.setItem(key(id), JSON.stringify(snapshot));
  } catch {
    // A full or disabled storage only loses the safety net.
  }
}

export function clearDraft(id: string | null) {
  try {
    sessionStorage.removeItem(key(id));
  } catch {
    // Nothing to clear.
  }
}
