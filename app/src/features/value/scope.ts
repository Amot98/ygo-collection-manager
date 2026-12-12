import type { CollectionFilters_Deserialize as CollectionFilters } from "@/bindings";

/**
 * What the value curve, the sets and the statistics count: the rows a collection search matches
 * (its text, the assistant's request and its filters), or the whole collection.
 */
export type ValueScope = { q: string | null; ask: string | null; filters: CollectionFilters };
export const WHOLE_COLLECTION: ValueScope = { q: null, ask: null, filters: {} };
