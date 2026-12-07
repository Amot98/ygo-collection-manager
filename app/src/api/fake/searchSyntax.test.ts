/** The simulated core reads the search syntax as the core does (crates/ygo-core search_syntax). */
import { matches, parse } from "@/api/fake/searchSyntax";

const hit = (q: string, text: string) => {
  const parsed = parse(q);
  return parsed !== null && matches(parsed, text);
};

describe("search syntax", () => {
  it("combines prefixes with AND, ignoring one-letter words and accents", () => {
    expect(hit("dark mag", "Dark Magician")).toBe(true);
    expect(hit("dark girl", "Dark Magician")).toBe(false);
    expect(hit("elan m", "Élan du Magicien")).toBe(true);
    expect(parse("d")).toBeNull();
  });

  it("reads OR in capitals and | as alternatives binding tighter than AND", () => {
    expect(hit('"Despia" OR "Marqué"', "Fusion Marquée")).toBe(true);
    expect(hit("despia | marqué", "Despia, Theater of the Branded")).toBe(true);
    expect(hit("despia OR marqué dragon", "Despia Dragon")).toBe(true);
    expect(hit("despia OR marqué dragon", "Despia Quaeritis")).toBe(false);
    expect(hit("dragon or", "Dragon d'Or")).toBe(true);
    expect(hit("dragon or", "Dragon Blanc")).toBe(false);
  });

  it("keeps quoted words in order, the last a prefix", () => {
    expect(hit('"dark magician"', "Dark Magician Girl")).toBe(true);
    expect(hit('"magician dark"', "Dark Magician")).toBe(false);
    expect(hit('"dragon d\'or"', "Dragon d'Or")).toBe(true);
  });

  it("excludes a -word only next to a searched term", () => {
    expect(hit("magician -girl", "Dark Magician Girl")).toBe(false);
    expect(hit("magician -girl", "Dark Magician")).toBe(true);
    expect(parse("-girl")).toBeNull();
    expect(hit("blue-eyes", "Blue-Eyes White Dragon")).toBe(true);
  });
});
