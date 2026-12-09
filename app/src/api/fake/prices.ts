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
const RARITY_FACTOR: Record<string, number> = { COMMON: 0.2, RARE: 0.6, SUPER_RARE: 1, ULTRA_RARE: 2.5 };

export class FakePrices {
  private snapshots: string[];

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
      .map(([set, , rarity], index) => this.price(card, set, rarity, index))
      .sort((a, b) => release(b.setCode).localeCompare(release(a.setCode)));
  }

  /** The base printing in `setCode`, or the cheapest one. */
  best(passcodes: number[], setCode: string | null): PrintingPrice[] {
    return passcodes.flatMap((passcode) => {
      const prices = this.cardPrices(passcode);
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
          trendCents: price.trendCents,
          avg30Cents: price.avg30Cents,
          exactMatch: price.exactMatch,
          updatedAt: price.updatedAt,
        }
      : null;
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
    const trend = (snapshot: number) => Math.round(base * (1 + 0.08 * snapshot - 0.03 * index));
    const latest = this.snapshots.length - 1;
    return {
      idProduct: (card.passcode % 1_000_000) + index,
      passcode: card.passcode,
      setCode,
      setName: this.sets().find((s) => s.code === setCode)?.name ?? null,
      productName: card.name,
      version: null,
      exactMatch: card.passcode !== 27204311,
      rarity: rarity as DatabaseRarity,
      rarityEstimated: index === 1,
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
