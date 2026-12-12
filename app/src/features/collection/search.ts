/**
 * The collection screen's state, kept in the route's search params: filters, text,
 * sort, page, page size, view. Validated by zod so a stale saved filter degrades instead of
 * breaking; a saved filter stores exactly this object (minus the page).
 */
import { z } from "zod";
import type { CollectionQuery_Deserialize as CollectionQuery } from "@/bindings";
import { CONDITIONS, LANGUAGES, RARITIES } from "@/domain/vocabulary";

export const PAGE_SIZES = [25, 50, 100] as const;
const DEFAULT_PAGE_SIZE = 50;

const sortKey = z.object({
  field: z.enum([
    "NAME",
    "SET",
    "ARCHETYPE",
    "RARITY",
    "LANGUAGE",
    "CONDITION",
    "FIRST_EDITION",
    "PRICE",
    "QUANTITY",
    "UPDATED",
  ]),
  direction: z.enum(["asc", "desc"]),
});

const strings = z.array(z.string()).optional();
const optionalNumber = z.number().nonnegative().optional();

export const collectionSearchSchema = z.object({
  q: z.string().optional(),
  /** The search assistant's request (D26), apart from `q`, which stays a name search. */
  ask: z.string().optional(),
  page: z.number().int().nonnegative().optional(),
  size: z.number().int().positive().max(100).optional(),
  view: z.enum(["table", "gallery", "sets", "stats"]).optional(),
  sort: z.array(sortKey).optional(),
  set: strings,
  archetype: strings,
  rarity: z.array(z.enum(RARITIES as [string, ...string[]])).optional(),
  language: z.array(z.enum(LANGUAGES as [string, ...string[]])).optional(),
  condition: z.array(z.enum(CONDITIONS as [string, ...string[]])).optional(),
  firstEdition: z.boolean().optional(),
  comment: z.string().optional(),
  /** Euros, as typed. */
  minPrice: optionalNumber,
  maxPrice: optionalNumber,
  minQuantity: optionalNumber,
  maxQuantity: optionalNumber,
});

export type CollectionSearch = z.infer<typeof collectionSearchSchema>;
export type CollectionSortKey = z.infer<typeof sortKey>;

/** Invalid params are dropped one by one rather than throwing the whole state away. */
export function parseCollectionSearch(raw: Record<string, unknown>): CollectionSearch {
  const result = collectionSearchSchema.safeParse(raw);
  if (result.success) return result.data;
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const field = collectionSearchSchema.shape[key as keyof CollectionSearch];
    if (field?.safeParse(value).success) kept[key] = value;
  }
  return kept as CollectionSearch;
}

const cents = (euros: number | undefined) => (euros == null ? null : Math.round(euros * 100));

export function toCollectionQuery(search: CollectionSearch): CollectionQuery {
  return {
    q: search.q?.trim() || null,
    ask: search.ask?.trim() || null,
    page: search.page ?? 0,
    pageSize: search.size ?? DEFAULT_PAGE_SIZE,
    sort: search.sort ?? [],
    filters: {
      set: search.set ?? [],
      archetype: search.archetype ?? [],
      rarity: (search.rarity ?? []) as never,
      language: (search.language ?? []) as never,
      condition: (search.condition ?? []) as never,
      firstEdition: search.firstEdition ?? null,
      comment: search.comment?.trim() || null,
      minPriceCents: cents(search.minPrice),
      maxPriceCents: cents(search.maxPrice),
      minQuantity: search.minQuantity ?? null,
      maxQuantity: search.maxQuantity ?? null,
    },
  };
}

/** The filters that narrow results (not text, sort, page or view). */
export const COLLECTION_FILTER_KEYS = [
  "set",
  "archetype",
  "rarity",
  "language",
  "condition",
  "firstEdition",
  "comment",
  "minPrice",
  "maxPrice",
  "minQuantity",
  "maxQuantity",
] as const;

export function activeFilterCount(search: Record<string, unknown>, keys: readonly string[]): number {
  return keys.filter((key) => {
    const value = search[key];
    return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== "" && value !== false;
  }).length;
}

export function withoutFilters<T extends Record<string, unknown>>(search: T, keys: readonly string[]): T {
  return Object.fromEntries(Object.entries(search).filter(([key]) => !keys.includes(key))) as T;
}
