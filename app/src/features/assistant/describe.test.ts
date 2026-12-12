/** The assistant's chips say what each part filters on, in the interface's words. */
import i18n from "@/i18n";
import { bounds, describe as describeFilter } from "@/features/assistant/describe";

const format = {
  number: (v: number) => new Intl.NumberFormat("fr-FR").format(v),
  money: (cents: number | null | undefined) =>
    new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format((cents ?? 0) / 100),
} as Parameters<typeof describeFilter>[2];

describe("assistant chips", () => {
  it("write bounds as a value, a minimum, a maximum or a range", () => {
    const show = String;
    expect(bounds({ min: 8, max: 8 }, show)).toBe("8");
    expect(bounds({ min: 2500, max: null }, show)).toBe("≥ 2500");
    expect(bounds({ min: null, max: 1000 }, show)).toBe("≤ 1000");
    expect(bounds({ min: 4, max: 6 }, show)).toBe("4 – 6");
  });

  it("name the dimension as the filters do, and the value in the vocabulary", () => {
    const t = i18n.t.bind(i18n);
    expect(describeFilter({ kind: "attribute", value: ["LIGHT"] }, t, format)).toEqual({
      label: "Attribut",
      value: "Lumière",
    });
    expect(
      describeFilter(
        {
          kind: "frame",
          value: ["NORMAL", "EFFECT", "RITUAL", "FUSION", "SYNCHRO", "XYZ", "LINK", "PENDULUM"],
        },
        t,
        format,
      ).value,
    ).toBe("Monstres");
    expect(describeFilter({ kind: "price", value: { min: 501, max: null } }, t, format)).toEqual({
      label: "Prix unitaire",
      value: `≥ ${format.money(501)}`,
    });
    expect(describeFilter({ kind: "limit", value: [0] }, t, format).value).toBe("Interdite");
  });
});
