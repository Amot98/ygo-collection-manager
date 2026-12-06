import {
  COLLECTION_FILTER_KEYS,
  activeFilterCount,
  parseCollectionSearch,
  toCollectionQuery,
  withoutFilters,
} from "@/features/collection/search";

describe("collection search params", () => {
  it("keeps the valid params of a partly invalid state", () => {
    expect(parseCollectionSearch({ q: "dark", page: -3, rarity: ["ULTRA_RARE", "SHINY"], size: 50 })).toEqual(
      { q: "dark", size: 50 },
    );
  });

  it("turns the price filters, typed in euros, into cents", () => {
    const query = toCollectionQuery({ minPrice: 0.1, maxPrice: 19.99, q: "  " });
    expect(query.q).toBeNull();
    expect(query.filters).toMatchObject({ minPriceCents: 10, maxPriceCents: 1999 });
    expect(query.page).toBe(0);
  });

  it("counts only the filters that narrow the results", () => {
    const search = {
      q: "dark",
      page: 2,
      view: "gallery" as const,
      set: ["LOB"],
      rarity: [],
      firstEdition: true,
      comment: "",
    };
    expect(activeFilterCount(search, COLLECTION_FILTER_KEYS)).toBe(2);
  });

  it("clears the filters but keeps the text, sort and view", () => {
    const search = {
      q: "dark",
      view: "gallery" as const,
      sort: [{ field: "NAME" as const, direction: "asc" as const }],
      set: ["LOB"],
      minPrice: 1,
    };
    expect(withoutFilters(search, COLLECTION_FILTER_KEYS)).toEqual({
      q: "dark",
      view: "gallery",
      sort: search.sort,
    });
  });
});
