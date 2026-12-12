import { describe, expect, it } from "vitest";
import { HISTORY_SIZE, readHistory, remember } from "@/components/layout/searchHistory";

describe("recent searches", () => {
  it("puts a search first, once, whatever its case and surrounding spaces", () => {
    expect(remember(["dark", "Blue-Eyes"], "  blue-eyes ")).toEqual(["blue-eyes", "dark"]);
  });

  it("ignores an empty search", () => {
    expect(remember(["dark"], "   ")).toEqual(["dark"]);
  });

  it("keeps the most recent ones only", () => {
    const many = Array.from({ length: HISTORY_SIZE }, (_, i) => `q${i}`);
    const next = remember(many, "new");
    expect(next).toHaveLength(HISTORY_SIZE);
    expect(next[0]).toBe("new");
    expect(next).not.toContain(`q${HISTORY_SIZE - 1}`);
  });

  it("reads a stored list as untrusted", () => {
    expect(readHistory(null)).toEqual([]);
    expect(readHistory("not json")).toEqual([]);
    expect(readHistory('{"a":1}')).toEqual([]);
    expect(readHistory('["dark", 3, " ", "Dark", "blue"]')).toEqual(["dark", "blue"]);
  });
});
