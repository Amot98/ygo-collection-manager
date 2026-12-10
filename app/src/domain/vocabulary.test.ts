import { describe, expect, it } from "vitest";
import { cardmarketRowUrl, statValue } from "@/domain/vocabulary";

describe("statValue", () => {
  it("prints « ? » for the database's -1 and for a missing value", () => {
    expect(statValue(-1)).toBe("?");
    expect(statValue(null)).toBe("?");
    expect(statValue(0)).toBe("0");
    expect(statValue(2500)).toBe("2500");
  });
});

describe("cardmarketRowUrl", () => {
  it("opens the priced product's page, and searches the name when the row has no price", () => {
    expect(cardmarketRowUrl({ name: "Dark Magician", market: { idProduct: 1234 } })).toBe(
      "https://www.cardmarket.com/fr/YuGiOh/Products?idProduct=1234",
    );
    expect(cardmarketRowUrl({ name: "Dark Magician", market: null })).toBe(
      "https://www.cardmarket.com/fr/YuGiOh/Products/Search?searchString=Dark%20Magician",
    );
  });
});
