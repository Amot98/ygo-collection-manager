/**
 * Simulated Cardmarket prices: a deterministic price for every printing of the sample Database,
 * three snapshots of history, the base-printing / cheapest rules of the core, and file
 * recognition by name for the import's three slots.
 */
import type {
  DatabaseRarity,
  MarketPrice_Serialize as MarketPrice,
  PriceFileInfo_Serialize as PriceFileInfo,
  PriceFileKind,
  PrintingPrice_Serialize as PrintingPrice,
  SetSummary_Serialize as SetSummary,
} from "@/bindings";
import { CoreError } from "@/api/core";
import type { FakeDatabaseCard } from "@/api/fake/databaseFixtures";

const SNAPSHOTS = [
  "2026-09-30T01:00:00.000000Z",
  "2026-10-14T00:53:33.000000Z",
  "2026-10-31T01:12:09.000000Z",
];
const DARK_MAGICIAN = 46986414;
const LOB_REPRINT = "Legend of Blue Eyes White Dragon (LDD)";
const RARITY_FACTOR: Record<string, number> = { COMMON: 0.2, RARE: 0.6, SUPER_RARE: 1, ULTRA_RARE: 2.5 };

export class FakePrices {
  private snapshots: string[];
  /** The rarities the user chose, by product id (`choose_price_rarity`). */
  private readonly chosen = new Map<number, DatabaseRarity>();
  /** The products the user removed (`remove_price_product`). */
  private readonly removed = new Set<number>();

  constructor(
    private readonly cards: () => FakeDatabaseCard[],
    private readonly sets: () => SetSummary[],
    empty = false,
  ) {
    this.snapshots = empty ? [] : SNAPSHOTS;
  }

  get updatedAt(): string | null {
    return this.snapshots.at(-1) ?? null;
  }

  /** The kept snapshots' dates, oldest first. */
  get dates(): string[] {
    return this.snapshots;
  }

  /** The trend of a set's base printing in every kept snapshot, as the collection's value uses it. */
  trends(setCode: string, passcode: number): (number | null)[] {
    const [price] = this.best([passcode], setCode);
    return price ? price.history.map((p) => p.trendCents) : [];
  }

  /** A new snapshot, as a completed import leaves. */
  addSnapshot(at: string) {
    this.snapshots = [...this.snapshots, at].slice(-12);
  }

  /** Every priced printing of a card, newest set first, with history. */
  cardPrices(passcode: number): PrintingPrice[] {
    const card = this.cards().find((c) => c.passcode === passcode);
    if (!card || !this.updatedAt) return [];
    const release = (code: string) => this.sets().find((s) => s.code === code)?.releaseDate ?? "";
    const seen = new Set<string>();
    return card.printings
      .filter(([set]) => !seen.has(set) && seen.add(set))
      .flatMap(([set, , rarity], index) => {
        const price = this.price(card, set, rarity, index);
        // One set code standing for two Cardmarket expansions: Dark Magician's LOB and its reprint
        // (dearer, so the card's cheapest price stays the same).
        return card.passcode === DARK_MAGICIAN && set === "LOB"
          ? [
              price,
              { ...this.price(card, set, rarity, index - 3), idExpansion: 2, expansionName: LOB_REPRINT },
            ]
          : [price];
      })
      .sort((a, b) => release(b.setCode).localeCompare(release(a.setCode)));
  }

  /** The base printing in `setCode`, or the cheapest one, among the products not removed. */
  best(passcodes: number[], setCode: string | null): PrintingPrice[] {
    return passcodes.flatMap((passcode) => {
      const prices = this.cardPrices(passcode).filter((p) => !p.removed);
      const pick = setCode
        ? prices.find((p) => p.setCode === setCode.toUpperCase())
        : [...prices].sort((a, b) => (a.trendCents ?? Infinity) - (b.trendCents ?? Infinity))[0];
      return pick ? [pick] : [];
    });
  }

  market(setCode: string, passcode: number): MarketPrice | null {
    const [price] = this.best([passcode], setCode);
    return price
      ? {
          idProduct: price.idProduct,
          trendCents: price.trendCents,
          avg30Cents: price.avg30Cents,
          exactMatch: price.exactMatch,
          updatedAt: price.updatedAt,
        }
      : null;
  }

  /** The user's rarity for a product: any but UNKNOWN. (The core also corrects the printings.) */
  choose(idProduct: number, rarity: DatabaseRarity | null): null {
    if (rarity === null) {
      this.chosen.delete(idProduct);
      return null;
    }
    this.product(idProduct);
    if (rarity === "UNKNOWN") {
      throw new CoreError({
        code: "VALIDATION",
        message: "UNKNOWN is not a rarity one can choose",
        fields: [{ path: "rarity", code: "unknown_value", value: rarity }],
      });
    }
    this.chosen.set(idProduct, rarity);
    return null;
  }

  /** A product that is not the card, out of its prices until restored. */
  remove(idProduct: number): null {
    this.product(idProduct);
    this.removed.add(idProduct);
    return null;
  }

  restore(idProduct: number): null {
    this.removed.delete(idProduct);
    return null;
  }

  /** The products the user removed, by id, as the corrections file lists them. */
  get removedProducts(): number[] {
    return [...this.removed].sort((a, b) => a - b);
  }

  private product(idProduct: number): PrintingPrice {
    const product = this.cards()
      .flatMap((card) => this.cardPrices(card.passcode))
      .find((price) => price.idProduct === idProduct);
    if (!product) {
      throw new CoreError({ code: "NOT_FOUND", message: `No priced product ${idProduct}`, fields: [] });
    }
    return product;
  }

  inspect(path: string): PriceFileInfo {
    const name = path.toLowerCase();
    const kind: PriceFileKind | null = name.includes("price_guide")
      ? "PRICE_GUIDE"
      : name.includes("nonsingles")
        ? "NON_SINGLES"
        : name.includes("singles")
          ? "SINGLES"
          : null;
    if (!kind) {
      throw new CoreError({
        code: "PRICE_FILE_UNREADABLE",
        message: "This file is not a Cardmarket export",
        fields: [],
      });
    }
    return { kind, createdAt: "2026-10-31T01:12:09+0100", rows: kind === "NON_SINGLES" ? 4_812 : 98_233 };
  }

  private price(card: FakeDatabaseCard, setCode: string, rarity: string, index: number): PrintingPrice {
    const base = ((card.passcode % 997) + 25) * (RARITY_FACTOR[rarity] ?? 4);
    // Up 8 % per fixture snapshot; a simulated update after them brings every price down 15 %,
    // so that a wishlist maximum between the two shows « passée sous votre seuil ».
    const growth = (snapshot: number) =>
      snapshot < SNAPSHOTS.length
        ? 1 + 0.08 * snapshot
        : Math.max(0.3, 1 + 0.08 * (SNAPSHOTS.length - 1) - 0.15 * (snapshot - SNAPSHOTS.length + 1));
    const trend = (snapshot: number) => Math.round(base * (growth(snapshot) - 0.03 * index));
    const latest = this.snapshots.length - 1;
    const idProduct = (card.passcode % 1_000_000) + index;
    const chosen = this.chosen.get(idProduct);
    const setRarities = [
      ...new Set(card.printings.filter(([set]) => set === setCode).map(([, , r]) => r as DatabaseRarity)),
    ];
    return {
      idProduct,
      passcode: card.passcode,
      setCode,
      setName: this.sets().find((s) => s.code === setCode)?.name ?? null,
      idExpansion: 1,
      expansionName: this.sets().find((s) => s.code === setCode)?.name ?? null,
      productName: card.name,
      version: null,
      exactMatch: card.passcode !== 27204311,
      rarity: chosen ?? (rarity as DatabaseRarity),
      rarityEstimated: chosen === undefined && index === 1,
      rarityChosen: chosen !== undefined,
      removed: this.removed.has(idProduct),
      setRarities,
      avgCents: trend(latest),
      lowCents: Math.round(trend(latest) * 0.6),
      trendCents: trend(latest),
      avg1Cents: Math.round(trend(latest) * 1.02),
      avg7Cents: Math.round(trend(latest) * 0.97),
      avg30Cents: Math.round(trend(latest) * 0.9),
      updatedAt: this.updatedAt ?? SNAPSHOTS[2] ?? "",
      history: this.snapshots.map((at, i) => ({ at, trendCents: trend(i) })),
    };
  }
}
