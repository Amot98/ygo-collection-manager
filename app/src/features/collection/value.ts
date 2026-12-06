import type { CollectionRow_Serialize as CollectionRow } from "@/bindings";

/** What a deletion takes off the estimated value: market trend where priced, own price otherwise. */
export const rowValue = (row: CollectionRow) => row.quantity * (row.market?.trendCents ?? row.priceCents);
