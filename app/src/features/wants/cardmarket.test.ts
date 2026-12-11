import { describe, expect, it } from "vitest";
import type { Want_Serialize as Want } from "@/bindings";
import { cardmarketWants, exportLosesDetails } from "@/features/wants/cardmarket";

const want = (over: Partial<Want>): Want => ({
  id: "w",
  passcode: 46986414,
  name: "Magicien Sombre",
  englishName: "Dark Magician",
  frame: "NORMAL",
  setCode: null,
  setName: null,
  expansionName: null,
  rarity: null,
  quantity: 1,
  maxPriceCents: null,
  price: null,
  below: false,
  newlyBelow: false,
  owned: 0,
  createdAt: "",
  updatedAt: "",
  ...over,
});

describe("cardmarketWants", () => {
  it("writes one English line per want, with Cardmarket's expansion when a set is targeted", () => {
    expect(
      cardmarketWants([
        want({ quantity: 3 }),
        want({
          englishName: "Ash Blossom & Joyous Spring",
          setCode: "MACR",
          setName: "Maximum Crisis",
          expansionName: "Maximum Crisis (Reprint)",
        }),
        want({ setCode: "LOB", setName: "Legend of Blue Eyes White Dragon" }),
      ]),
    ).toBe(
      [
        "3x Dark Magician",
        "1x Ash Blossom & Joyous Spring (Maximum Crisis (Reprint))",
        "1x Dark Magician (Legend of Blue Eyes White Dragon)",
      ].join("\n"),
    );
  });

  it("knows when the format leaves something out", () => {
    expect(exportLosesDetails([want({})])).toBe(false);
    expect(exportLosesDetails([want({ rarity: "ULTRA_RARE" })])).toBe(true);
    expect(exportLosesDetails([want({ maxPriceCents: 500 })])).toBe(true);
  });
});
