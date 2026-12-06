import { describe, expect, it } from "vitest";
import { statValue } from "@/domain/vocabulary";

describe("statValue", () => {
  it("prints « ? » for the catalogue's -1 and for a missing value", () => {
    expect(statValue(-1)).toBe("?");
    expect(statValue(null)).toBe("?");
    expect(statValue(0)).toBe("0");
    expect(statValue(2500)).toBe("2500");
  });
});
