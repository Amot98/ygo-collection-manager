/**
 * The simulated wishlist: in memory, merged by target and priced from the simulated snapshots with
 * the core's rules (`crates/ygo-core/src/wants`): the cheapest product matching the target, below
 * the maximum, « passée sous votre seuil » when it was above it in the snapshot before.
 */
import type {
  AddedWants,
  CardLanguage,
  Want_Serialize as Want,
  WantInput_Deserialize as WantInput,
  WantInput_Serialize as StoredInput,
} from "@/bindings";
import { CoreError } from "@/api/core";
import type { FakeCollection } from "@/api/fake/collection";
import type { FakeDatabase } from "@/api/fake/database";

const BATCH_MAX = 500;
const QUANTITY_MAX = 99;
const SET_CODE_MAX = 8;
const PRICE_MAX_CENTS = 100_000_000;

type Stored = {
  id: string;
  passcode: number;
  setCode: string | null;
  rarity: Want["rarity"];
  quantity: number;
  maxPriceCents: number | null;
  createdAt: string;
  updatedAt: string;
};

type Field = { path: string; code: string; value?: string };

const refuse = (fields: Field[]) =>
  new CoreError({ code: "VALIDATION", message: fields.map((f) => `${f.path}: ${f.code}`).join("; "), fields });

/** Two wants to start from: one whose price an update brings below its maximum, one without. */
export const SAMPLE_WANTS: Stored[] = [
  {
    id: "0193a3c4-0000-7000-8000-00000000f001",
    passcode: 14558127, // Ash Blossom
    setCode: null,
    rarity: null,
    quantity: 3,
    maxPriceCents: 4_000,
    createdAt: "2026-11-20T18:00:00.000000Z",
    updatedAt: "2026-11-20T18:00:00.000000Z",
  },
  {
    id: "0193a3c4-0000-7000-8000-00000000f002",
    passcode: 46986414, // Dark Magician
    setCode: "LOB",
    rarity: "ULTRA_RARE",
    quantity: 1,
    maxPriceCents: null,
    createdAt: "2026-11-22T10:00:00.000000Z",
    updatedAt: "2026-11-22T10:00:00.000000Z",
  },
];

export class FakeWants {
  private wants: Stored[];
  private sequence = 0;

  constructor(
    private readonly database: FakeDatabase,
    private readonly collection: FakeCollection,
    empty = false,
  ) {
    this.wants = empty ? [] : SAMPLE_WANTS.map((w) => ({ ...w }));
  }

  list(lang: CardLanguage): Want[] {
    return this.wants
      .map((w) => this.shown(w, lang))
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name, "fr", { sensitivity: "base" }) ||
          (a.setCode ?? "").localeCompare(b.setCode ?? "") ||
          (a.rarity ?? "").localeCompare(b.rarity ?? ""),
      );
  }

  add(inputs: WantInput[], now: string): AddedWants {
    if (inputs.length === 0 || inputs.length > BATCH_MAX)
      throw refuse([{ path: "wants", code: "size", value: String(BATCH_MAX) }]);
    const fields: Field[] = [];
    const valid = inputs.map((input, i) => this.validated(input, `wants[${i}].`, fields));
    if (fields.length) throw refuse(fields);
    let merged = 0;
    const ids = valid.map((input) => {
      const existing = this.target(input);
      if (existing) {
        existing.quantity = Math.max(existing.quantity, input.quantity);
        if (input.maxPriceCents != null) existing.maxPriceCents = input.maxPriceCents;
        existing.updatedAt = now;
        merged += 1;
        return existing.id;
      }
      this.sequence += 1;
      const id = `0193a3c4-0000-7000-8000-${(0xf100 + this.sequence).toString(16).padStart(12, "0")}`;
      this.wants.push({ id, ...input, createdAt: now, updatedAt: now });
      return id;
    });
    return { ids, merged };
  }

  update(id: string, input: WantInput, now: string): null {
    const fields: Field[] = [];
    const valid = this.validated(input, "", fields);
    if (fields.length) throw refuse(fields);
    const other = this.target(valid);
    if (other && other.id !== id) throw refuse([{ path: "setCode", code: "taken", value: other.id }]);
    const want = this.wants.find((w) => w.id === id);
    if (!want) throw new CoreError({ code: "NOT_FOUND", message: `No want has the id ${id}`, fields: [] });
    Object.assign(want, valid, { updatedAt: now });
    return null;
  }

  delete(ids: string[]): StoredInput[] {
    if (ids.length === 0 || ids.length > BATCH_MAX)
      throw refuse([{ path: "ids", code: "size", value: String(BATCH_MAX) }]);
    return ids.flatMap((id) => {
      const want = this.wants.find((w) => w.id === id);
      if (!want) return [];
      this.wants = this.wants.filter((w) => w.id !== id);
      return [
        {
          passcode: want.passcode,
          setCode: want.setCode,
          rarity: want.rarity,
          quantity: want.quantity,
          maxPriceCents: want.maxPriceCents,
        },
      ];
    });
  }

  private target(input: Pick<Stored, "passcode" | "setCode" | "rarity">): Stored | undefined {
    return this.wants.find(
      (w) =>
        w.passcode === input.passcode &&
        (w.setCode ?? "") === (input.setCode ?? "") &&
        (w.rarity ?? "") === (input.rarity ?? ""),
    );
  }

  private validated(input: WantInput, prefix: string, fields: Field[]) {
    if (!this.database.names(input.passcode, "en"))
      fields.push({ path: `${prefix}passcode`, code: "unknown_card", value: String(input.passcode) });
    const setCode = input.setCode?.trim().toUpperCase() || null;
    if (setCode && [...setCode].length > SET_CODE_MAX)
      fields.push({ path: `${prefix}setCode`, code: "too_long", value: String(SET_CODE_MAX) });
    if (input.quantity < 1) fields.push({ path: `${prefix}quantity`, code: "min", value: "1" });
    else if (input.quantity > QUANTITY_MAX)
      fields.push({ path: `${prefix}quantity`, code: "max", value: String(QUANTITY_MAX) });
    const maxPriceCents = input.maxPriceCents ?? null;
    if (maxPriceCents != null && maxPriceCents > PRICE_MAX_CENTS)
      fields.push({ path: `${prefix}maxPriceCents`, code: "max", value: String(PRICE_MAX_CENTS) });
    return {
      passcode: input.passcode,
      setCode,
      rarity: input.rarity ?? null,
      quantity: input.quantity,
      maxPriceCents,
    };
  }

  private shown(w: Stored, lang: CardLanguage): Want {
    const names = this.database.names(w.passcode, lang);
    const [ownership] = this.collection.ownership([w.passcode]);
    const owned = (ownership?.copies ?? [])
      .filter((c) => (!w.setCode || c.set === w.setCode) && (!w.rarity || c.rarity === w.rarity))
      .reduce((sum, c) => sum + c.quantity, 0);
    // The cheapest priced product matching the target, now and in the snapshot before.
    const matching = this.database.prices
      .cardPrices(w.passcode)
      .filter(
        (p) => !p.removed && (!w.setCode || p.setCode === w.setCode) && (!w.rarity || p.rarity === w.rarity),
      );
    const at = (back: number) =>
      matching
        .map((p) => ({ p, trend: p.history.at(-1 - back)?.trendCents ?? null }))
        .filter((x): x is { p: typeof x.p; trend: number } => x.trend != null)
        .sort((a, b) => a.trend - b.trend || a.p.idProduct - b.p.idProduct)[0];
    const current = at(0);
    const previous = at(1);
    const below = current != null && w.maxPriceCents != null && current.trend <= w.maxPriceCents;
    return {
      id: w.id,
      passcode: w.passcode,
      name: names?.name ?? String(w.passcode),
      englishName: names?.englishName ?? String(w.passcode),
      frame: names?.frame ?? null,
      setCode: w.setCode,
      setName: w.setCode ? this.database.setName(w.setCode) : null,
      expansionName: w.setCode && current ? current.p.expansionName : null,
      rarity: w.rarity,
      quantity: w.quantity,
      maxPriceCents: w.maxPriceCents,
      price: current
        ? {
            idProduct: current.p.idProduct,
            setCode: current.p.setCode,
            trendCents: current.trend,
            previousTrendCents: previous?.trend ?? null,
            updatedAt: current.p.updatedAt,
          }
        : null,
      below,
      newlyBelow: below && previous != null && w.maxPriceCents != null && previous.trend > w.maxPriceCents,
      owned,
      createdAt: w.createdAt,
      updatedAt: w.updatedAt,
    };
  }
}
