/** The Database screen's state in the route's search params, as for the collection. */
import { z } from "zod";
import type { DatabaseQuery_Deserialize as DatabaseQuery, CardLanguage, CardType } from "@/bindings";
import { ATTRIBUTES, FRAMES, MONSTER_FRAMES, RARITIES } from "@/domain/vocabulary";

export const DATABASE_PAGE_SIZE = 20;

const sortKey = z.object({
  field: z.enum(["NAME", "ARCHETYPE", "LEVEL", "ATK", "DEF"]),
  direction: z.enum(["asc", "desc"]),
});
const optionalInt = z.number().int().optional();

export const databaseSearchSchema = z.object({
  q: z.string().optional(),
  /** The search assistant's request (D26), apart from `q`, which stays a name search. */
  ask: z.string().optional(),
  page: z.number().int().nonnegative().optional(),
  view: z.enum(["table", "gallery"]).optional(),
  sort: z.array(sortKey).optional(),
  set: z.string().optional(),
  ownership: z.enum(["any", "owned", "missing"]).optional(),
  rarity: z.array(z.enum(RARITIES as [string, ...string[]])).optional(),
  limit: z.array(z.number().int().min(0).max(2)).optional(),
  frame: z.array(z.enum(FRAMES as [string, ...string[]])).optional(),
  attribute: z.array(z.enum(ATTRIBUTES as [string, ...string[]])).optional(),
  type: z.array(z.string()).optional(),
  subtype: z.array(z.string()).optional(),
  archetype: z.array(z.string()).optional(),
  minLevel: optionalInt,
  maxLevel: optionalInt,
  minAtk: optionalInt,
  maxAtk: optionalInt,
  minDef: optionalInt,
  maxDef: optionalInt,
});

export type DatabaseSearch = z.infer<typeof databaseSearchSchema>;
export type DatabaseSortKey = z.infer<typeof sortKey>;

export function parseDatabaseSearch(raw: Record<string, unknown>): DatabaseSearch {
  const result = databaseSearchSchema.safeParse(raw);
  if (result.success) return result.data;
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const field = databaseSearchSchema.shape[key as keyof DatabaseSearch];
    if (field?.safeParse(value).success) kept[key] = value;
  }
  return kept as DatabaseSearch;
}

/** Monster filters only mean something with a monster frame checked. */
export const hasMonsterFrame = (search: DatabaseSearch) =>
  (search.frame ?? []).some((f) => MONSTER_FRAMES.includes(f as never));

/** Card types by frame group : a spell is never a Dragon. */
const MONSTER_TYPES = [
  "AQUA",
  "BEAST",
  "BEAST_WARRIOR",
  "CREATOR_GOD",
  "CYBERSE",
  "DINOSAUR",
  "DIVINE_BEAST",
  "DRAGON",
  "FAIRY",
  "FIEND",
  "FISH",
  "ILLUSION",
  "INSECT",
  "MACHINE",
  "PLANT",
  "PSYCHIC",
  "PYRO",
  "REPTILE",
  "ROCK",
  "SEA_SERPENT",
  "SPELLCASTER",
  "THUNDER",
  "WARRIOR",
  "WINGED_BEAST",
  "WYRM",
  "ZOMBIE",
] as const;
const SPELL_TYPES = ["NORMAL", "CONTINUOUS", "EQUIP", "QUICK_PLAY", "FIELD", "RITUAL"] as const;
const TRAP_TYPES = ["NORMAL", "CONTINUOUS", "COUNTER"] as const;

/** The types the checked frames allow, in reading order; none without a frame. */
export function typesForFrames(frames: readonly string[] | undefined): CardType[] {
  const allowed = new Set<string>();
  for (const frame of frames ?? []) {
    const group = MONSTER_FRAMES.includes(frame as never)
      ? MONSTER_TYPES
      : frame === "SPELL"
        ? SPELL_TYPES
        : frame === "TRAP"
          ? TRAP_TYPES
          : [];
    for (const type of group) allowed.add(type);
  }
  return [...new Set<string>([...MONSTER_TYPES, ...SPELL_TYPES, ...TRAP_TYPES])].filter((t) =>
    allowed.has(t),
  ) as CardType[];
}

export const MONSTER_KEYS = [
  "attribute",
  "subtype",
  "minLevel",
  "maxLevel",
  "minAtk",
  "maxAtk",
  "minDef",
  "maxDef",
] as const;
export const SET_KEYS = ["rarity", "ownership"] as const;

/**
 * Removes what has become meaningless: monster filters without a monster frame, types the frames
 * do not allow, rarity and ownership without a set.
 */
export function consistent(search: DatabaseSearch): DatabaseSearch {
  const dropped: readonly string[] = [
    ...(hasMonsterFrame(search) ? [] : MONSTER_KEYS),
    ...(search.set ? [] : SET_KEYS),
  ];
  const next = Object.fromEntries(
    Object.entries(search).filter(([key]) => !dropped.includes(key)),
  ) as DatabaseSearch;
  // A type the checked frames no longer allow is dropped, the others kept.
  if (next.type) {
    const allowed: readonly string[] = typesForFrames(next.frame);
    const kept = next.type.filter((t) => allowed.includes(t));
    if (kept.length) next.type = kept;
    else delete next.type;
  }
  return next;
}

export const DATABASE_FILTER_KEYS = [
  "set",
  "ownership",
  "rarity",
  "limit",
  "frame",
  "type",
  ...MONSTER_KEYS,
  "archetype",
] as const;

export function toDatabaseQuery(search: DatabaseSearch, lang: CardLanguage): DatabaseQuery {
  const s = consistent(search);
  return {
    q: s.q?.trim() || null,
    ask: s.ask?.trim() || null,
    lang,
    page: s.page ?? 0,
    pageSize: DATABASE_PAGE_SIZE,
    sort: s.sort ?? [],
    filters: {
      set: s.set ?? null,
      ownership: s.ownership ?? null,
      rarity: (s.rarity ?? []) as never,
      limit: s.limit ?? [],
      frame: (s.frame ?? []) as never,
      attribute: (s.attribute ?? []) as never,
      cardType: (s.type ?? []) as never,
      subtype: (s.subtype ?? []) as never,
      archetype: s.archetype ?? [],
      minLevel: s.minLevel ?? null,
      maxLevel: s.maxLevel ?? null,
      minAtk: s.minAtk ?? null,
      maxAtk: s.maxAtk ?? null,
      minDef: s.minDef ?? null,
      maxDef: s.maxDef ?? null,
    },
  };
}
