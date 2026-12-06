import { renderHook } from "@testing-library/react";
import i18n from "@/i18n";
import { useFormat } from "@/lib/format";

// Intl separates thousands and the currency with (narrow) no-break spaces.
const nbsp = (text: string) => text.replace(/\s/g, " ");

describe("formatting", () => {
  it("writes money from cents and ordinals the French way", () => {
    const { result } = renderHook(() => useFormat());
    expect(nbsp(result.current.money(128450))).toBe("1 284,50 €");
    expect(result.current.money(null)).toBe("—");
    expect([1, 2, 11].map(result.current.ordinal)).toEqual(["1re", "2e", "11e"]);
    expect(result.current.duration(312_000)).toBe("5 min 12 s");
  });

  it("follows the interface language", async () => {
    await i18n.changeLanguage("en");
    const { result } = renderHook(() => useFormat());
    expect(result.current.money(128450)).toBe("€1,284.50");
    expect([1, 2, 3, 4, 11, 22].map(result.current.ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "22nd",
    ]);
  });
});
