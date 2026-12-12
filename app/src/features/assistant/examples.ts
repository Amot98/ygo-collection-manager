/** The examples the dialog offers, one per kind of request (i18n keys under `assistant`). */
export const COLLECTION_EXAMPLES = [
  "exampleLevel",
  "examplePrice",
  "exampleSet",
  "exampleDoubles",
  "exampleBanlist",
  "exampleAtk",
] as const;

export const DATABASE_EXAMPLES = [
  "exampleLevel",
  "exampleBanlist",
  "exampleAtk",
  "exampleSet",
  "exampleCheap",
  "exampleMissing",
] as const;

export type Example = (typeof COLLECTION_EXAMPLES)[number] | (typeof DATABASE_EXAMPLES)[number];
