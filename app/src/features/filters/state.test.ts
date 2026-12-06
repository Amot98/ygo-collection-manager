import { describe, expect, it } from "vitest";
import { parseCollectionSearch } from "@/features/collection/search";
import { readState, stateOf } from "@/features/filters/state";

describe("saved filter state", () => {
  it("keeps nested keys, such as a sort key's field and direction", () => {
    const search = { comment: "CM", sort: [{ field: "PRICE", direction: "desc" }], page: 3 };
    expect(JSON.parse(stateOf(search))).toEqual({
      comment: "CM",
      sort: [{ field: "PRICE", direction: "desc" }],
    });
  });

  it("is the same whatever the key order, at every depth", () => {
    expect(stateOf({ sort: [{ direction: "asc", field: "NAME" }], q: "a" })).toBe(
      stateOf({ q: "a", sort: [{ field: "NAME", direction: "asc" }] }),
    );
  });

  it("reapplies a state saved with emptied sort keys without them", () => {
    const state = parseCollectionSearch(readState('{"comment":"CM","sort":[{}]}'));
    expect(state).toEqual({ comment: "CM" });
  });

  it("reads anything but a JSON object as no state", () => {
    expect(readState("not json")).toEqual({});
    expect(readState("[1]")).toEqual({});
    expect(readState("null")).toEqual({});
  });
});
