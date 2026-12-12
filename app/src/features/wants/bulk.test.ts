import { describe, expect, it } from "vitest";
import type { Want_Serialize as Want } from "@/bindings";
import { bulkWantChanges } from "@/features/wants/bulk";

const want = (id: string, patch: Partial<Want> = {}): Want => ({
  id,
  passcode: 46986414,
  name: "Magicien Sombre",
  englishName: "Dark Magician",
  frame: "NORMAL",
  setCode: "LOB",
  setName: null,
  expansionName: null,
  rarity: "ULTRA_RARE",
  quantity: 2,
  maxPriceCents: 500,
  price: null,
  below: false,
  newlyBelow: false,
  owned: 0,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  ...patch,
});

describe("bulkWantChanges", () => {
  it("keeps the target and changes only what was asked", () => {
    const [change] = bulkWantChanges([want("a")], 4, { op: "keep", cents: null });
    expect(change).toEqual({
      id: "a",
      want: { passcode: 46986414, setCode: "LOB", rarity: "ULTRA_RARE", quantity: 4, maxPriceCents: 500 },
    });
  });

  it("replaces or clears the maximum of every want", () => {
    const wants = [want("a"), want("b", { maxPriceCents: null, quantity: 1 })];
    expect(bulkWantChanges(wants, null, { op: "set", cents: 250 }).map((c) => c.want)).toMatchObject([
      { quantity: 2, maxPriceCents: 250 },
      { quantity: 1, maxPriceCents: 250 },
    ]);
    expect(
      bulkWantChanges(wants, null, { op: "clear", cents: null }).map((c) => c.want.maxPriceCents),
    ).toEqual([null, null]);
  });
});
