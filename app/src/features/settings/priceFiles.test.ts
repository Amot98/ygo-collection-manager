import { describe, expect, it } from "vitest";
import type { PriceFileKind } from "@/bindings";
import { allPlaced, fileName, placeFiles } from "@/features/settings/priceFiles";

const file = (path: string, kind: PriceFileKind | null) => ({
  path,
  info: kind ? { kind, createdAt: null, rows: 1 } : null,
});

describe("placing price files", () => {
  it("puts each file in the slot of its kind, whatever the order", () => {
    const { slots, unreadable } = placeFiles({}, [
      file("C:/a/products_nonsingles_3.json", "NON_SINGLES"),
      file("C:/a/price_guide_3.json", "PRICE_GUIDE"),
      file("C:/a/products_singles_3.json", "SINGLES"),
    ]);
    expect(slots.priceGuide?.path).toBe("C:/a/price_guide_3.json");
    expect(slots.singles?.path).toBe("C:/a/products_singles_3.json");
    expect(slots.nonSingles?.path).toBe("C:/a/products_nonsingles_3.json");
    expect(unreadable).toEqual([]);
    expect(allPlaced(slots)).toBe(true);
  });

  it("keeps what it cannot place apart, and the slots it does not fill as they were", () => {
    const before = placeFiles({}, [file("C:/old/price_guide.json", "PRICE_GUIDE")]).slots;
    const { slots, unreadable } = placeFiles(before, [
      file("C:/new/singles.json", "SINGLES"),
      file("C:/new/notes.json", null),
    ]);
    expect(slots.priceGuide?.path).toBe("C:/old/price_guide.json");
    expect(slots.singles?.path).toBe("C:/new/singles.json");
    expect(unreadable).toEqual(["C:/new/notes.json"]);
    expect(allPlaced(slots)).toBe(false);
  });

  it("names a file by its last path segment", () => {
    expect(fileName("C:\\Users\\me\\price_guide_3.json")).toBe("price_guide_3.json");
    expect(fileName("/home/me/a.json")).toBe("a.json");
  });
});
