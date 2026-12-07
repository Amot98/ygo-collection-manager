import type { CollectionFilters_Deserialize as CollectionFilters } from "@/bindings";

/** What the value curve values: the rows a collection search matches, or the whole collection. */
export type ValueScope = { q: string | null; filters: CollectionFilters };
export const WHOLE_COLLECTION: ValueScope = { q: null, filters: {} };
