/**
 * The three Cardmarket files of a price import, and where chosen or dropped files go: each into
 * the slot of the kind the core read in it, whatever its name or the order it came in.
 */
import type { PriceFileInfo_Serialize as PriceFileInfo, PriceFileKind } from "@/bindings";

export type Slot = "priceGuide" | "singles" | "nonSingles";
export const SLOTS: readonly Slot[] = ["priceGuide", "singles", "nonSingles"];
export const SLOT_KIND: Record<Slot, PriceFileKind> = {
  priceGuide: "PRICE_GUIDE",
  singles: "SINGLES",
  nonSingles: "NON_SINGLES",
};
const SLOT_OF_KIND = Object.fromEntries(SLOTS.map((slot) => [SLOT_KIND[slot], slot])) as Record<
  PriceFileKind,
  Slot
>;

/** A slot's file: `error` when it is not the slot's kind or could not be read. */
export type SlotState = { path: string; info: PriceFileInfo | null; error: string | null };
export type Slots = Partial<Record<Slot, SlotState>>;

/** What the core said of each file: what it is, or `null` when it is no Cardmarket export. */
export type Inspected = { path: string; info: PriceFileInfo | null };

/**
 * Files into their slots: each recognised one replaces what its slot held (the last one wins when
 * two are of the same kind); the others are returned to be named.
 */
export function placeFiles(slots: Slots, files: Inspected[]): { slots: Slots; unreadable: string[] } {
  const next = { ...slots };
  const unreadable: string[] = [];
  for (const { path, info } of files) {
    if (info) next[SLOT_OF_KIND[info.kind]] = { path, info, error: null };
    else unreadable.push(path);
  }
  return { slots: next, unreadable };
}

/** All three slots hold the right file. */
export const allPlaced = (slots: Slots) => SLOTS.every((slot) => slots[slot]?.info && !slots[slot]?.error);

export const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
