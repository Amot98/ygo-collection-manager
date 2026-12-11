/**
 * The wishlist as Cardmarket's Wants import reads it (Acheter › Mes Wants › a list › paste): one
 * card per line, « 3x English name », the expansion in parentheses when a set is targeted —
 * Cardmarket's own name for it when the prices told it, the Database's otherwise. Rarity and
 * maximum price are not part of that format: they are set per card on Cardmarket.
 */
import type { Want_Serialize as Want } from "@/bindings";

export function cardmarketWants(wants: readonly Want[]): string {
  return wants
    .map((want) => {
      const expansion = want.setCode ? (want.expansionName ?? want.setName) : null;
      return `${want.quantity}x ${want.englishName.trim()}${expansion ? ` (${expansion.trim()})` : ""}`;
    })
    .join("\n");
}

/** Whether some line leaves something out that the list holds (a rarity, a set Cardmarket may not
 * name, a maximum), for the copy's toast to say so. */
export const exportLosesDetails = (wants: readonly Want[]) =>
  wants.some(
    (w) =>
      w.rarity != null || w.maxPriceCents != null || (w.setCode != null && !w.expansionName && !w.setName),
  );
