import { describe, expect, it } from "vitest";
import { exactNameQuery, parseExactName } from "./exactName";

describe("exact-name queries", () => {
  it("quote the name, doubling the quotes it holds", () => {
    expect(exactNameQuery("Dark Magician")).toBe('"Dark Magician"');
    expect(exactNameQuery('"Infernoble Arms - Durendal"')).toBe('"""Infernoble Arms - Durendal"""');
  });

  it("are read back to the name, and other queries are not", () => {
    for (const name of ["Dark Magician", '"Infernoble Arms - Durendal"'])
      expect(parseExactName(exactNameQuery(name))).toBe(name);
    expect(parseExactName('"Despia" OR "Marqué"')).toBeNull();
    expect(parseExactName('""')).toBeNull();
    expect(parseExactName("Dark Magician")).toBeNull();
  });
});
