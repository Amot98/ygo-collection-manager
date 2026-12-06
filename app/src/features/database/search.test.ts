import {
  consistent,
  hasMonsterFrame,
  parseDatabaseSearch,
  toCatalogueQuery,
  typesForFrames,
} from "@/features/database/search";

describe("Database search params", () => {
  it("drops monster filters once no monster frame is checked", () => {
    const search = { frame: ["SPELL"], attribute: ["DARK"], minAtk: 2000 };
    expect(hasMonsterFrame(search)).toBe(false);
    expect(consistent(search)).toEqual({ frame: ["SPELL"] });
    expect(consistent({ ...search, frame: ["SPELL", "EFFECT"] })).toEqual({
      frame: ["SPELL", "EFFECT"],
      attribute: ["DARK"],
      minAtk: 2000,
    });
  });

  it("offers the types of the checked frames only, and drops the others", () => {
    expect(typesForFrames([])).toEqual([]);
    expect(typesForFrames(["SPELL", "TRAP"])).toEqual([
      "NORMAL",
      "CONTINUOUS",
      "EQUIP",
      "QUICK_PLAY",
      "FIELD",
      "RITUAL",
      "COUNTER",
    ]);
    expect(typesForFrames(["EFFECT"])).toContain("DRAGON");
    expect(consistent({ frame: ["SPELL"], type: ["QUICK_PLAY", "DRAGON"] })).toEqual({
      frame: ["SPELL"],
      type: ["QUICK_PLAY"],
    });
    expect(consistent({ type: ["QUICK_PLAY"] })).toEqual({});
  });

  it("drops rarity and ownership without a set", () => {
    expect(consistent({ rarity: ["ULTRA_RARE"], ownership: "owned", limit: [0] })).toEqual({ limit: [0] });
    expect(consistent({ set: "LOB", rarity: ["ULTRA_RARE"], ownership: "owned" })).toEqual({
      set: "LOB",
      rarity: ["ULTRA_RARE"],
      ownership: "owned",
    });
  });

  it("builds the core query in the card language, page size 20", () => {
    const query = toCatalogueQuery(
      { q: " magicien ", type: ["SPELLCASTER"], frame: ["NORMAL"], page: 2 },
      "fr",
    );
    expect(query).toMatchObject({ q: "magicien", lang: "fr", page: 2, pageSize: 20 });
    expect(query.filters).toMatchObject({
      cardType: ["SPELLCASTER"],
      frame: ["NORMAL"],
      set: null,
      ownership: null,
    });
  });

  it("ignores an unknown value without losing the rest", () => {
    expect(parseDatabaseSearch({ q: "x", frame: ["NOPE"], limit: [1] })).toEqual({ q: "x", limit: [1] });
  });
});
