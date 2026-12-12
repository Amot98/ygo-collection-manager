import { afterEach, describe, expect, it } from "vitest";
import { readDraft } from "@/features/decks/drafts";

const lists = { main: [1, 2], extra: [], side: [] };

describe("readDraft", () => {
  afterEach(() => sessionStorage.clear());

  it("reads a group kept before « at most » as « at least » its minimum", () => {
    sessionStorage.setItem(
      "ygo.deck.draft.d",
      JSON.stringify({ name: "Deck", cover: null, lists, handGroups: [{ name: "S", min: 2, cards: [1] }] }),
    );
    expect(readDraft("d")?.handGroups).toEqual([{ name: "S", bound: "atLeast", count: 2, cards: [1] }]);
  });

  it("reads a group kept as « at most 0 » as « exactly 0 »", () => {
    const group = { name: "B", bound: "atMost", count: 0, cards: [1, 2] };
    sessionStorage.setItem(
      "ygo.deck.draft.d",
      JSON.stringify({ name: "Deck", cover: null, lists, handGroups: [group] }),
    );
    expect(readDraft("d")?.handGroups).toEqual([{ ...group, bound: "exactly" }]);
  });

  it("keeps an « exactly » or « at most » group and refuses an unknown bound", () => {
    const group = { name: "B", bound: "atMost", count: 4, cards: [1, 2] };
    sessionStorage.setItem(
      "ygo.deck.draft.d",
      JSON.stringify({ name: "Deck", cover: null, lists, handGroups: [group] }),
    );
    expect(readDraft("d")?.handGroups).toEqual([group]);
    const one = { ...group, bound: "exactly", count: 1 };
    sessionStorage.setItem(
      "ygo.deck.draft.d",
      JSON.stringify({ name: "Deck", cover: null, lists, handGroups: [one] }),
    );
    expect(readDraft("d")?.handGroups).toEqual([one]);
    sessionStorage.setItem(
      "ygo.deck.draft.d",
      JSON.stringify({ name: "Deck", cover: null, lists, handGroups: [{ ...group, bound: "between" }] }),
    );
    expect(readDraft("d")).toBeNull();
  });
});
