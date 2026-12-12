/**
 * The search assistant's request applied to rows, as the core does it
 * (`crates/ygo-core/src/collection/ask.rs`): nothing understood is a name search; filters only
 * apply as they are; any other part is its filter or its words in the name, or (`together`) all
 * the parts as filters or all their words in the name.
 */
import type {
  Bounds_Serialize as Bounds,
  CollectionCard_Serialize as CollectionCard,
  ReadFilter_Serialize as ReadFilter,
  SearchReading_Serialize as SearchReading,
} from "@/bindings";
import type { FakeDatabaseCard } from "@/api/fake/databaseFixtures";
import { matches, parse } from "@/api/fake/searchSyntax";

/** What the Database says of a row's card; `null` when it does not know the passcode. */
export type CardFacts = Pick<
  FakeDatabaseCard,
  "frame" | "attribute" | "cardType" | "subtypes" | "level" | "atk" | "def" | "limit"
>;

export type RowFacts = { card: CardFacts | null; trendCents: number | null };

export const within = (value: number | null | undefined, b: Bounds) =>
  (b.min == null && b.max == null) ||
  (value != null && (b.min == null || value >= b.min) && (b.max == null || value <= b.max));

/** An ATK or DEF of « ? » (-1) is in no range. */
const known = (value: number | null | undefined, b: Bounds) =>
  (b.min == null && b.max == null) || (value != null && value >= 0 && within(value, b));

function passes(filter: ReadFilter, row: CollectionCard, facts: RowFacts): boolean {
  const card = facts.card;
  switch (filter.kind) {
    case "frame":
      return card !== null && filter.value.includes(card.frame);
    case "pendulum":
      return card?.frame === "PENDULUM";
    case "attribute":
      return card?.attribute != null && filter.value.includes(card.attribute);
    case "cardType":
      return card?.cardType != null && filter.value.includes(card.cardType);
    case "subtype":
      return card !== null && card.subtypes.some((s) => filter.value.includes(s));
    case "level":
      return (
        card !== null && card.frame !== "XYZ" && card.frame !== "LINK" && within(card.level, filter.value)
      );
    case "rank":
      return card?.frame === "XYZ" && within(card.level, filter.value);
    case "linkRating":
      return card?.frame === "LINK" && within(card.level, filter.value);
    case "atk":
      return card !== null && known(card.atk, filter.value);
    case "def":
      return card !== null && known(card.def, filter.value);
    case "limit":
      return card !== null && filter.value.includes(card.limit);
    case "language":
      return filter.value.includes(row.language);
    case "condition":
      return filter.value.includes(row.condition);
    case "rarity":
      return filter.value.includes(row.rarity);
    case "set":
      return filter.value.includes(row.set.toUpperCase());
    case "edition":
      return row.firstEdition === (filter.value === "FIRST");
    case "price":
      return within(row.priceCents, filter.value);
    case "market":
      return facts.trendCents != null && within(facts.trendCents, filter.value);
    case "quantity":
      return within(row.quantity, filter.value);
    case "ownership":
      return true; // Every row is owned: possession is said, never applied here.
  }
}

/** Whether `text`, in the search syntax, finds `name`; `null` when it searches nothing. */
const nameMatch = (text: string) => {
  const parsed = parse(text);
  return parsed && ((name: string) => matches(parsed, name));
};

/** The words left for the name: exclusions alone (`-blanc`) only exclude. */
function nameCondition(name: string): ((name: string) => boolean) | null {
  const searched = nameMatch(name);
  if (searched) return searched;
  const excluded = name
    .split(/\s+/u)
    .filter((w) => w.startsWith("-"))
    .map((w) => w.slice(1))
    .join(" ");
  const found = nameMatch(excluded);
  return found && ((n: string) => !found(n));
}

/**
 * The test an item must pass, whatever the space (`search_reading/apply.rs`): `passes` reads one
 * filter, `names` gives the names searched; `null` when the request can match nothing.
 */
export function readingMatcher<T>(
  reading: SearchReading,
  text: string,
  passesFilter: (filter: ReadFilter, item: T) => boolean,
  names: (item: T) => string[],
): ((item: T) => boolean) | null {
  const named = (test: ((name: string) => boolean) | null, item: T) =>
    test !== null && names(item).some((n) => test(n));
  if (!reading.parts.length) {
    const test = nameMatch(text);
    return test && ((item) => named(test, item));
  }
  const only = reading.parts.filter((p) => p.onlyFilter);
  const either = reading.parts.filter((p) => !p.onlyFilter);
  const leftover = reading.name ? nameCondition(reading.name) : null;
  const together = nameMatch(either.map((p) => p.text).join(" "));
  return (item) =>
    only.every((p) => passesFilter(p.filter, item)) &&
    (!leftover || named(leftover, item)) &&
    (reading.together
      ? either.every((p) => passesFilter(p.filter, item)) || named(together, item)
      : either.every((p) => passesFilter(p.filter, item) || named(nameMatch(p.text), item)));
}

/** The test a collection row must pass; `null` when the request can match nothing. */
export function askMatcher(
  reading: SearchReading,
  text: string,
): ((row: CollectionCard, facts: RowFacts) => boolean) | null {
  const test = readingMatcher<[CollectionCard, RowFacts]>(
    reading,
    text,
    (filter, [row, facts]) => passes(filter, row, facts),
    ([row]) => [row.name],
  );
  return test && ((row, facts) => test([row, facts]));
}

/** What the card is, for the filters that read the card only (frame, attribute, level…). */
export function cardPasses(filter: ReadFilter, card: CardFacts): boolean {
  return passes(filter, {} as CollectionCard, { card, trendCents: null });
}
