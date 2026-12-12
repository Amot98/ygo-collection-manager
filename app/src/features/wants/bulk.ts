import type { Want_Serialize as Want, WantInput_Deserialize as WantInput } from "@/bindings";

export type Op = "keep" | "set" | "clear";

/** What a want is, as the core takes it back. */
export const wantInput = (want: Want): WantInput => ({
  passcode: want.passcode,
  setCode: want.setCode,
  rarity: want.rarity,
  quantity: want.quantity,
  maxPriceCents: want.maxPriceCents,
});

/** The changes a bulk edit makes: the quantity replaced, the maximum replaced or cleared. */
export function bulkWantChanges(
  wants: Want[],
  quantity: number | null,
  max: { op: Op; cents: number | null },
): { id: string; want: WantInput }[] {
  return wants.map((want) => ({
    id: want.id,
    want: {
      ...wantInput(want),
      quantity: quantity ?? want.quantity,
      maxPriceCents: max.op === "set" ? max.cents : max.op === "clear" ? null : want.maxPriceCents,
    },
  }));
}
