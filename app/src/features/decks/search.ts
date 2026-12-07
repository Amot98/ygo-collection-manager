/** The deck builder's state in the route: the Database panel's search and filters, the check. */
import { z } from "zod";

export const QUICK_FILTERS = ["all", "monsters", "spells", "traps", "extra"] as const;
export type QuickFilter = (typeof QUICK_FILTERS)[number];
export const CHECKS = ["normal", "ownership", "genesys"] as const;
export type DeckCheck = (typeof CHECKS)[number];
export const VIEWS = ["tiles", "list"] as const;
export type DeckView = (typeof VIEWS)[number];

const schema = z.object({
  q: z.string().optional(),
  kind: z.enum(QUICK_FILTERS).optional(),
  /** « Possédées uniquement »: on by default while the ownership check is on. */
  owned: z.boolean().optional(),
  check: z.enum(CHECKS).optional(),
  /** One tile per copy, or a list of names and quantities. */
  view: z.enum(VIEWS).optional(),
});

export type DeckSearch = z.infer<typeof schema>;

export function parseDeckSearch(raw: Record<string, unknown>): DeckSearch {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const field = schema.shape[key as keyof DeckSearch];
    if (field?.safeParse(value).success) kept[key] = value;
  }
  return kept as DeckSearch;
}
