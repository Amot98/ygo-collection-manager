/**
 * What the interface knows about the wire vocabulary beyond its labels: short codes, tiers,
 * colour utilities, display orders. Labels are translated (`vocabulary.*.ts`); codes are not.
 */
import type { Attribute, DatabaseRarity, CollectionRarity, Condition, Frame, Language } from "@/bindings";

export const CONDITIONS: readonly Condition[] = ["MT", "NM", "EX", "GD", "LP", "PL", "PO"];
export const LANGUAGES: readonly Language[] = ["FR", "EN", "DE", "IT", "ES", "PT"];
export const FRAMES: readonly Frame[] = [
  "NORMAL",
  "EFFECT",
  "RITUAL",
  "FUSION",
  "SYNCHRO",
  "XYZ",
  "LINK",
  "PENDULUM",
  "SPELL",
  "TRAP",
  "TOKEN",
  "SKILL",
];
export const MONSTER_FRAMES: readonly Frame[] = [
  "NORMAL",
  "EFFECT",
  "RITUAL",
  "FUSION",
  "SYNCHRO",
  "XYZ",
  "LINK",
  "PENDULUM",
];
export const ATTRIBUTES: readonly Attribute[] = ["DARK", "LIGHT", "EARTH", "WATER", "FIRE", "WIND", "DIVINE"];

type Rarity = CollectionRarity | DatabaseRarity;

/** Rarities in the order a player reads them, common to rarest. */
export const RARITIES: readonly Rarity[] = [
  "COMMON",
  "RARE",
  "SUPER_RARE",
  "ULTRA_RARE",
  "OVERFRAME_ULTRA_RARE",
  "SECRET_RARE",
  "ULTIMATE_RARE",
  "GHOST_RARE",
  "STARLIGHT_RARE",
  "OVERFRAME_STARLIGHT_RARE",
  "COLLECTOR_RARE",
  "QUARTER_CENTURY_SECRET_RARE",
  "PRISMATIC_SECRET_RARE",
  "PLATINUM_RARE",
  "PLATINUM_SECRET_RARE",
  "GOLD_RARE",
  "GOLD_SECRET_RARE",
  "GOLD_GHOST_RARE",
  "GRAND_MASTER_RARE",
  "FOIL_RARE",
  "UNKNOWN",
];

/** What the rarity filters offer: « Inconnue » matches nothing anyone looks for. */
export const FILTER_RARITIES: readonly Rarity[] = RARITIES.filter((r) => r !== "UNKNOWN");

/** The handful shown as quick pills before « Autres… ». */
export const COMMON_RARITIES: readonly Rarity[] = [
  "COMMON",
  "RARE",
  "SUPER_RARE",
  "ULTRA_RARE",
  "SECRET_RARE",
];

export const RARITY_CODE: Record<Rarity, string> = {
  COMMON: "C",
  FOIL_RARE: "SFR",
  RARE: "R",
  SUPER_RARE: "SR",
  ULTRA_RARE: "UR",
  OVERFRAME_ULTRA_RARE: "OFUR",
  SECRET_RARE: "ScR",
  PRISMATIC_SECRET_RARE: "PScR",
  PLATINUM_RARE: "PlR",
  PLATINUM_SECRET_RARE: "PlScR",
  COLLECTOR_RARE: "CR",
  ULTIMATE_RARE: "UtR",
  GOLD_RARE: "GUR",
  GOLD_SECRET_RARE: "GScR",
  GOLD_GHOST_RARE: "GGR",
  GHOST_RARE: "GR",
  QUARTER_CENTURY_SECRET_RARE: "QCScR",
  STARLIGHT_RARE: "StR",
  OVERFRAME_STARLIGHT_RARE: "OFStR",
  GRAND_MASTER_RARE: "GMR",
  UNKNOWN: "?",
};

export const CONDITION_DOT: Record<Condition, string> = {
  MT: "bg-condition-mt",
  NM: "bg-condition-nm",
  EX: "bg-condition-ex",
  GD: "bg-condition-gd",
  LP: "bg-condition-lp",
  PL: "bg-condition-pl",
  PO: "bg-condition-po",
};

export const CONDITION_TINT: Record<Condition, string> = {
  MT: "bg-condition-mt/13 border-condition-mt/45",
  NM: "bg-condition-nm/13 border-condition-nm/45",
  EX: "bg-condition-ex/13 border-condition-ex/45",
  GD: "bg-condition-gd/13 border-condition-gd/45",
  LP: "bg-condition-lp/13 border-condition-lp/45",
  PL: "bg-condition-pl/13 border-condition-pl/45",
  PO: "bg-condition-po/13 border-condition-po/45",
};

export const FRAME_COLOR: Record<Frame, string> = {
  NORMAL: "bg-frame-normal",
  EFFECT: "bg-frame-effect",
  RITUAL: "bg-frame-ritual",
  FUSION: "bg-frame-fusion",
  SYNCHRO: "bg-frame-synchro",
  XYZ: "bg-frame-xyz",
  LINK: "bg-frame-link",
  PENDULUM: "bg-frame-pendulum",
  SPELL: "bg-frame-spell",
  TRAP: "bg-frame-trap",
  TOKEN: "bg-frame-token",
  SKILL: "bg-frame-skill",
};

export const FRAME_BORDER: Record<Frame, string> = {
  NORMAL: "border-frame-normal",
  EFFECT: "border-frame-effect",
  RITUAL: "border-frame-ritual",
  FUSION: "border-frame-fusion",
  SYNCHRO: "border-frame-synchro",
  XYZ: "border-frame-xyz",
  LINK: "border-frame-link",
  PENDULUM: "border-frame-pendulum",
  SPELL: "border-frame-spell",
  TRAP: "border-frame-trap",
  TOKEN: "border-frame-token",
  SKILL: "border-frame-skill",
};

/** Cardmarket's search, in French. */
export const cardmarketUrl = (name: string) =>
  `https://www.cardmarket.com/fr/YuGiOh/Products/Search?searchString=${encodeURIComponent(name)}`;

/** A Cardmarket product's own page, where Cardmarket shows its rarity and edition. */
export const cardmarketProductUrl = (idProduct: number) =>
  `https://www.cardmarket.com/fr/YuGiOh/Products?idProduct=${idProduct}`;

/** Where a collection row is sold: its priced product's page, else a search for its name. */
export const cardmarketRowUrl = (row: { name: string; market?: { idProduct: number } | null }) =>
  row.market ? cardmarketProductUrl(row.market.idProduct) : cardmarketUrl(row.name);

/**
 * An ATK or DEF as printed: the Database (YGOPRODeck) stores the printed « ? » as -1, and a
 * monster without a value shows « ? » too.
 */
export const statValue = (value: number | null | undefined) =>
  value == null || value < 0 ? "?" : String(value);
