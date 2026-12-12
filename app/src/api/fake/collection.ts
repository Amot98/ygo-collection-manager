/**
 * The simulated collection: the rules the screens can see, in memory — merge on add, refused
 * colliding edits, stale versions, bulk patches, search with filters/sort/pagination/totals, the
 * state-based journal, saved filters and a pretend file system for CSV.
 *
 * It mirrors crates/ygo-core/src/collection and history closely enough for the UI; the core's
 * own tests are what prove the real behaviour.
 */
import type {
  AddedCard,
  AddedCards,
  BulkOutcome,
  BulkUpdate,
  CardKind_Serialize as CardKind,
  CardLanguage,
  CardOwnership_Serialize as CardOwnership,
  Change_Serialize as Change,
  ChangeKind,
  CollectionBreakdown_Serialize as CollectionBreakdown,
  CollectionCard_Serialize as CollectionCard,
  CollectionFilters_Deserialize as CollectionFilters,
  CollectionPage_Serialize as CollectionPage,
  MarketPrice_Serialize as MarketPrice,
  PriceMove,
  PriceMoves_Serialize as PriceMoves,
  CollectionQuery_Deserialize as CollectionQuery,
  CollectionSummary_Serialize as CollectionSummary,
  ExportOutcome,
  FilterScope,
  History_Serialize as History,
  HistoryOutcome_Serialize as HistoryOutcome,
  ImportMode,
  ImportOutcome_Serialize as ImportOutcome,
  SaveFilter,
  SavedFilter,
  SearchReading_Serialize as SearchReading,
  SetCompletion_Serialize as SetCompletion,
  SetOption_Serialize as SetOption,
  UpsertCard_Deserialize as UpsertCard,
  ValuePoint,
} from "@/bindings";
import { CONDITIONS, LANGUAGES, RARITIES } from "@/domain/vocabulary";
import { CoreError } from "@/api/core";
import { askMatcher, type CardFacts } from "@/api/fake/assistant";
import { readSearch } from "@/api/fake/searchReading";
import { matches, parse } from "@/api/fake/searchSyntax";

const MAX_CHANGES = 100;

type Tally = { copies: number; rows: number; valueCents: number };
/** How many card names a change carries, as the core's `NAMES_SHOWN`. */
const NAMES_SHOWN = 3;
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const printingKey = (
  c: Pick<UpsertCard, "passcode" | "language" | "set" | "rarity" | "firstEdition" | "condition">,
) => [c.passcode, c.language, c.set, c.rarity, c.firstEdition, c.condition].join("|");

const sameContent = (a: CollectionCard, b: CollectionCard) =>
  printingKey(a) === printingKey(b) &&
  a.name === b.name &&
  a.quantity === b.quantity &&
  a.archetype === b.archetype &&
  a.priceCents === b.priceCents &&
  a.comment === b.comment;

const blank = (value: string | null | undefined) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const fail = (code: CoreError["code"], message: string, fields: CoreError["fields"] = []) =>
  new CoreError({ code, message, fields });

type Entry = { cardId: string; before: CollectionCard | null; after: CollectionCard | null };
type StoredChange = Change & { sequence: number; entries: Entry[] };

let counter = 0;
const newId = () => `fake-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export class FakeCollection {
  private rows = new Map<string, CollectionCard>();
  private changes: StoredChange[] = [];
  private filters: SavedFilter[] = [];
  readonly createdAt = "2026-01-01T09:00:00.000000Z";
  /** Set by the simulated core once prices exist: the market price of a row's printing. */
  priceOf: (setCode: string, passcode: number) => MarketPrice | null = () => null;
  pricesUpdatedAt: () => string | null = () => null;
  /** Set by the simulated Database: a card's name in a language, `null` when unknown. */
  nameOf: (passcode: number, lang: CardLanguage) => string | null = () => null;
  /** Set by the simulated Database: a card's frame, type and abilities, `null` when unknown. */
  kindOf: (passcode: number) => CardKind | null = () => null;
  /** Set by the simulated Database: what a card is, for the search assistant's filters. */
  cardOf: (passcode: number) => CardFacts | null = () => null;
  /** The kept snapshots' dates, oldest first, and a row's trend in each (`null` when unpriced). */
  snapshotDates: () => string[] = () => [];
  trendsOf: (setCode: string, passcode: number) => (number | null)[] = () => [];
  /** The Database's sets, each with the cards it prints, for set completion. */
  setCatalog: () => { code: string; name: string; releaseDate: string | null; passcodes: number[] }[] =
    () => [];
  /** The cheapest trend of a card in a set, for what completing it costs. */
  trendIn: (setCode: string, passcode: number) => number | null = () => null;
  private updatedAt = this.createdAt;

  constructor(
    seed: CollectionCard[] = [],
    /** The simulated disk the CSV commands read and write. */
    readonly files = new Map<string, string>(),
    private clock: () => string = () => new Date().toISOString().replace("Z", "000Z"),
  ) {
    for (const row of seed) this.rows.set(row.id, { ...row });
  }

  // ── rows ─────────────────────────────────────────────────────────────────────────────────

  summary(): CollectionSummary {
    const all = [...this.rows.values()];
    return {
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      totalCards: all.reduce((sum, c) => sum + c.quantity, 0),
      rows: all.length,
      declaredValueCents: all.reduce((sum, c) => sum + c.quantity * c.priceCents, 0),
      estimatedValueCents: this.estimate(all),
      pricedRows: all.filter((c) => this.priceOf(c.set, c.passcode)?.trendCents != null).length,
      pricesUpdatedAt: this.pricesUpdatedAt(),
    };
  }

  /** Σ quantity × market trend when priced, the user's price otherwise (D10). */
  private estimate(rows: CollectionCard[]): number {
    return rows.reduce(
      (sum, c) => sum + c.quantity * (this.priceOf(c.set, c.passcode)?.trendCents ?? c.priceCents),
      0,
    );
  }

  addCard(card: UpsertCard): AddedCard {
    const [result] = this.merge([this.validate(card, "")], "ADD", null);
    if (!result) throw fail("INTERNAL", "merge returned nothing");
    return { id: result.card.id, merged: result.merged, quantity: result.card.quantity };
  }

  addCards(cards: UpsertCard[]): AddedCards {
    this.checkBatch("cards", cards.length);
    const valid = cards.map((card, i) => this.validate(card, `cards[${i}].`));
    const results = this.merge(valid, "BULK_ADD", null);
    return { ids: results.map((r) => r.card.id), merged: results.filter((r) => r.merged).length };
  }

  updateCard(id: string, expectedVersion: number, input: UpsertCard): CollectionCard {
    const card = this.validate(input, "");
    const current = this.rows.get(id);
    if (!current) throw fail("NOT_FOUND", "This card is no longer in the collection");
    if (current.version !== expectedVersion)
      throw fail("STALE_VERSION", "This card was changed in the meantime");
    const other = [...this.rows.values()].find((r) => r.id !== id && printingKey(r) === printingKey(card));
    if (other) {
      throw fail("CONFLICT_PRINTING", "The collection already has a row for this printing", [
        { path: "existingId", code: "conflict", value: other.id },
      ]);
    }
    const candidate: CollectionCard = { ...current, ...card };
    if (sameContent(candidate, current)) return current;
    const updated = { ...candidate, version: current.version + 1, updatedAt: this.clock() };
    this.rows.set(id, updated);
    this.touch();
    this.record("UPDATE", [{ cardId: id, before: current, after: updated }], null);
    return updated;
  }

  bulkUpdate(update: BulkUpdate): BulkOutcome {
    this.checkBatch("ids", update.ids.length);
    if (update.priceCents.op === "clear") throw fail("VALIDATION", "priceCents: required");
    const text = (patch: BulkUpdate["comment"]) =>
      patch.op === "keep" ? undefined : patch.op === "clear" ? null : blank(patch.value);
    const comment = text(update.comment);
    const archetype = text(update.archetype);
    const entries: Entry[] = [];
    for (const id of update.ids) {
      const current = this.rows.get(id);
      if (!current) continue;
      const next = {
        ...current,
        ...(comment !== undefined && { comment }),
        ...(archetype !== undefined && { archetype }),
        ...(update.priceCents.op === "set" && { priceCents: update.priceCents.value }),
      };
      if (sameContent(next, current)) continue;
      const stored = { ...next, version: current.version + 1, updatedAt: this.clock() };
      this.rows.set(id, stored);
      entries.push({ cardId: id, before: current, after: stored });
    }
    if (entries.length) {
      this.touch();
      this.record("BULK_UPDATE", entries, null);
    }
    return { affected: entries.length, missing: update.ids.filter((id) => !this.rows.has(id)) };
  }

  deleteCard(id: string): null {
    const current = this.rows.get(id);
    if (!current) throw fail("NOT_FOUND", "This card is no longer in the collection");
    this.rows.delete(id);
    this.touch();
    this.record("DELETE", [{ cardId: id, before: current, after: null }], null);
    return null;
  }

  deleteCards(ids: string[]): BulkOutcome {
    this.checkBatch("ids", ids.length);
    const entries: Entry[] = [];
    for (const id of ids) {
      const current = this.rows.get(id);
      if (!current) continue;
      this.rows.delete(id);
      entries.push({ cardId: id, before: current, after: null });
    }
    if (entries.length) {
      this.touch();
      this.record("BULK_DELETE", entries, null);
    }
    return { affected: entries.length, missing: ids.filter((id) => !entries.some((e) => e.cardId === id)) };
  }

  ownership(passcodes: number[]): CardOwnership[] {
    this.checkBatch("passcodes", passcodes.length);
    return [...new Set(passcodes)].map((passcode) => {
      const copies = [...this.rows.values()]
        .filter((r) => r.passcode === passcode)
        .sort((a, b) => a.set.localeCompare(b.set) || a.rarity.localeCompare(b.rarity));
      return { passcode, totalQuantity: copies.reduce((s, c) => s + c.quantity, 0), copies };
    });
  }

  archetypes(): string[] {
    return [...new Set([...this.rows.values()].flatMap((r) => (r.archetype ? [r.archetype] : [])))].sort();
  }

  sets(): SetOption[] {
    return [...new Set([...this.rows.values()].map((r) => r.set))]
      .sort()
      .map((code) => ({ code, name: null }));
  }

  // ── search ───────────────────────────────────────────────────────────────────────────────

  search(query: CollectionQuery): CollectionPage {
    if (query.pageSize < 1 || query.pageSize > 100)
      throw fail("VALIDATION", "pageSize must be between 1 and 100");
    const ask = query.ask?.trim() || null;
    const reading = ask ? this.read(ask) : null;
    const owned = this.ownedPasscode(query.q);
    if (owned.length) return { ...this.page(owned, 0, owned.length), reading };
    const hits = this.matching(query.q, query.filters ?? {}, ask);
    if (!hits) return { ...this.page([], query.page, query.pageSize), reading };
    // The request's own relevance orders first by default: rows its whole text names.
    const named = ask && !query.sort?.length ? parse(ask) : null;
    const relevance = (r: CollectionCard) => (named && matches(named, r.name) ? 0 : 1);

    const keys = query.sort?.length ? query.sort : [{ field: "NAME" as const, direction: "asc" as const }];
    const value = (r: CollectionCard, field: (typeof keys)[number]["field"]): string | number | null =>
      ({
        NAME: fold(r.name),
        SET: r.set,
        ARCHETYPE: r.archetype,
        // The vocabularies' own order, as the core sorts them.
        RARITY: RARITIES.indexOf(r.rarity),
        LANGUAGE: LANGUAGES.indexOf(r.language),
        CONDITION: CONDITIONS.indexOf(r.condition),
        FIRST_EDITION: r.firstEdition ? 1 : 0,
        PRICE: r.priceCents,
        QUANTITY: r.quantity,
        UPDATED: r.updatedAt,
      })[field];
    hits.sort((a, b) => {
      if (relevance(a) !== relevance(b)) return relevance(a) - relevance(b);
      for (const { field, direction } of keys) {
        const [x, y] = [value(a, field), value(b, field)];
        if (x === y) continue;
        if (x == null) return 1;
        if (y == null) return -1;
        const order = x < y ? -1 : 1;
        return direction === "desc" ? -order : order;
      }
      return a.id < b.id ? -1 : 1;
    });
    return { ...this.page(hits, query.page, query.pageSize), reading };
  }

  /** How the assistant reads a request here: set codes are the Database's and the rows'. */
  private read(ask: string): SearchReading {
    const sets = new Set([
      ...this.setCatalog().map((s) => s.code),
      ...[...this.rows.values()].map((r) => r.set),
    ]);
    return readSearch(ask, "COLLECTION", (code) => sets.has(code));
  }

  /** The rows a numeric `q` names, when it is an owned passcode (the core's shortcut). */
  private ownedPasscode(q: string | null | undefined): CollectionCard[] {
    const text = q?.trim();
    return text && /^\d+$/.test(text)
      ? [...this.rows.values()].filter((r) => r.passcode === Number(text))
      : [];
  }

  /**
   * The rows text, filters and the assistant's request match, unsorted; `null` when the text or
   * the request can match nothing.
   */
  private matching(
    q: string | null | undefined,
    f: CollectionFilters,
    ask: string | null = null,
  ): CollectionCard[] | null {
    const asked = ask ? askMatcher(this.read(ask), ask) : null;
    if (ask && !asked) return null;
    const text = q?.trim();
    const comment = blank(f.comment);
    const nameQuery = text ? parse(text) : null;
    const commentQuery = comment ? parse(comment) : null;
    if ((text && !nameQuery) || (comment && !commentQuery)) return null;
    const inList = <T>(list: T[] | undefined, value: T) => !list?.length || list.includes(value);
    return [...this.rows.values()].filter(
      (r) =>
        (!nameQuery || matches(nameQuery, r.name)) &&
        (!commentQuery || matches(commentQuery, r.comment)) &&
        inList(
          f.set?.map((s) => s.toUpperCase()),
          r.set,
        ) &&
        inList(f.archetype, r.archetype ?? "") &&
        inList(f.rarity, r.rarity) &&
        inList(f.language, r.language) &&
        inList(f.condition, r.condition) &&
        (f.firstEdition !== true || r.firstEdition) &&
        (f.minPriceCents == null || r.priceCents >= f.minPriceCents) &&
        (f.maxPriceCents == null || r.priceCents <= f.maxPriceCents) &&
        (f.minQuantity == null || r.quantity >= f.minQuantity) &&
        (f.maxQuantity == null || r.quantity <= f.maxQuantity) &&
        (!asked ||
          asked(r, {
            card: this.cardOf(r.passcode),
            trendCents: this.priceOf(r.set, r.passcode)?.trendCents ?? null,
          })),
    );
  }

  /** Today's matching rows priced at every kept snapshot (D15), oldest first. */
  valueHistory(q: string | null, ask: string | null, filters: CollectionFilters): ValuePoint[] {
    const owned = this.ownedPasscode(q);
    const rows = owned.length ? owned : this.matching(q, filters, ask);
    if (!rows) return [];
    return this.snapshotDates().map((at, i) => {
      let estimatedValueCents = 0;
      let pricedRows = 0;
      for (const row of rows) {
        const trend = this.trendsOf(row.set, row.passcode)[i] ?? null;
        if (trend != null) pricedRows++;
        estimatedValueCents += row.quantity * (trend ?? row.priceCents);
      }
      return { at, estimatedValueCents, pricedRows };
    });
  }

  /**
   * The printings (card, set, rarity) whose trend moved by at least `percent` between the two
   * latest snapshots, largest move first (`crates/ygo-core/src/prices/moves.rs`).
   */
  priceMoves(lang: CardLanguage, percent: number): PriceMoves {
    const dates = this.snapshotDates();
    if (dates.length < 2) return { percent, previousAt: null, latestAt: null, moves: [] };
    const printings = new Map<string, PriceMove>();
    for (const row of this.rows.values()) {
      const key = `${row.passcode}|${row.set}|${row.rarity}`;
      const known = printings.get(key);
      if (known) {
        known.quantity += row.quantity;
        continue;
      }
      const trends = this.trendsOf(row.set, row.passcode);
      printings.set(key, {
        passcode: row.passcode,
        name: this.nameOf(row.passcode, lang) ?? row.name,
        setCode: row.set,
        rarity: row.rarity,
        quantity: row.quantity,
        previousCents: trends.at(-2) ?? 0,
        currentCents: trends.at(-1) ?? 0,
      });
    }
    const change = (m: PriceMove) => Math.abs(m.currentCents - m.previousCents) / m.previousCents;
    const moves = [...printings.values()]
      .filter(
        (m) =>
          m.previousCents > 0 &&
          m.currentCents !== m.previousCents &&
          Math.abs(m.currentCents - m.previousCents) * 100 >= m.previousCents * percent,
      )
      .sort(
        (a, b) =>
          change(b) - change(a) ||
          a.name.localeCompare(b.name, "fr", { sensitivity: "base" }) ||
          a.setCode.localeCompare(b.setCode),
      );
    return { percent, previousAt: dates.at(-2) ?? null, latestAt: dates.at(-1) ?? null, moves };
  }

  /** Each set the matching copies hold a card of: owned out of its cards, the rest's cost (D16). */
  setCompletion(q: string | null, ask: string | null, filters: CollectionFilters): SetCompletion[] {
    const owned = this.ownedPasscode(q);
    const rows = owned.length ? owned : this.matching(q, filters, ask);
    if (!rows) return [];
    const held = new Set(rows.map((r) => `${r.set}|${r.passcode}`));
    return this.setCatalog()
      .flatMap((set) => {
        const members = [...new Set(set.passcodes)];
        const have = members.filter((p) => held.has(`${set.code}|${p}`)).length;
        if (!have) return [];
        const trends = members
          .filter((p) => !held.has(`${set.code}|${p}`))
          .map((p) => this.trendIn(set.code, p));
        return [
          {
            code: set.code,
            name: set.name,
            releaseDate: set.releaseDate,
            total: members.length,
            owned: have,
            missingCostCents: trends.reduce<number>((sum, t) => sum + (t ?? 0), 0),
            missingUnpriced: trends.filter((t) => t == null).length,
          },
        ];
      })
      .sort(
        (a, b) =>
          b.owned / b.total - a.owned / a.total ||
          (b.releaseDate ?? "").localeCompare(a.releaseDate ?? "") ||
          a.code.localeCompare(b.code),
      );
  }

  /** The matching rows divided by rarity, language, condition, set and archetype (D18). */
  breakdown(q: string | null, ask: string | null, filters: CollectionFilters): CollectionBreakdown {
    const owned = this.ownedPasscode(q);
    const rows = (owned.length ? owned : this.matching(q, filters, ask)) ?? [];
    const valued = rows.map((row) => ({
      row,
      value: row.quantity * (this.priceOf(row.set, row.passcode)?.trendCents ?? row.priceCents),
    }));
    const tally = <K>(key: (row: CollectionCard) => K) => {
      const parts = new Map<K, Tally>();
      for (const { row, value } of valued) {
        const part = parts.get(key(row)) ?? { copies: 0, rows: 0, valueCents: 0 };
        part.copies += row.quantity;
        part.rows += 1;
        part.valueCents += value;
        parts.set(key(row), part);
      }
      return parts;
    };
    const inOrder = <K>(order: readonly K[], key: (row: CollectionCard) => K) => {
      const parts = tally(key);
      return order.flatMap((k) => {
        const part = parts.get(k);
        return part ? [[k, part] as const] : [];
      });
    };
    const largestFirst = <K>(parts: Map<K, Tally>) =>
      [...parts].sort(
        ([a, x], [b, y]) => y.copies - x.copies || String(a ?? "￿").localeCompare(String(b ?? "￿")),
      );
    const names = new Map(this.setCatalog().map((set) => [set.code, set.name]));
    return {
      total: [...tally(() => 0).values()][0] ?? { copies: 0, rows: 0, valueCents: 0 },
      rarities: inOrder(RARITIES as CollectionCard["rarity"][], (r) => r.rarity).map(([rarity, t]) => ({
        rarity,
        ...t,
      })),
      languages: inOrder(LANGUAGES, (r) => r.language).map(([language, t]) => ({ language, ...t })),
      conditions: inOrder(CONDITIONS, (r) => r.condition).map(([condition, t]) => ({ condition, ...t })),
      sets: largestFirst(tally((r) => r.set.toUpperCase())).map(([code, t]) => ({
        code,
        name: names.get(code) ?? null,
        ...t,
      })),
      archetypes: largestFirst(tally((r) => r.archetype ?? null)).map(([archetype, t]) => ({
        archetype,
        ...t,
      })),
    };
  }

  private page(hits: CollectionCard[], page: number, pageSize: number): CollectionPage {
    const declared = hits.reduce((s, c) => s + c.quantity * c.priceCents, 0);
    return {
      items: hits.slice(page * pageSize, (page + 1) * pageSize).map((card) => ({
        ...card,
        market: this.priceOf(card.set, card.passcode),
        kind: this.kindOf(card.passcode),
      })),
      totalCount: hits.length,
      page,
      pageSize,
      totalPages: Math.ceil(hits.length / Math.max(pageSize, 1)),
      totalCards: hits.reduce((s, c) => s + c.quantity, 0),
      declaredValueCents: declared,
      estimatedValueCents: this.estimate(hits),
      reading: null,
    };
  }

  // ── history ──────────────────────────────────────────────────────────────────────────────

  history(limit: number): History {
    if (limit < 1 || limit > MAX_CHANGES) throw fail("VALIDATION", "limit must be between 1 and 100");
    const sorted = [...this.changes].sort((a, b) => b.sequence - a.sequence);
    return {
      changes: sorted.slice(0, limit).map((stored) => {
        const change: Partial<StoredChange> = { ...stored };
        delete change.entries;
        delete change.sequence;
        return change as Change;
      }),
      canUndo: sorted.some((c) => !c.undone),
      canRedo: sorted.some((c) => c.undone),
    };
  }

  undo(): HistoryOutcome {
    const change = [...this.changes].filter((c) => !c.undone).sort((a, b) => b.sequence - a.sequence)[0];
    if (!change) throw fail("NOTHING_TO_UNDO", "Nothing to undo");
    return this.outcome(this.apply(change, true));
  }

  redo(): HistoryOutcome {
    const change = [...this.changes].filter((c) => c.undone).sort((a, b) => a.sequence - b.sequence)[0];
    if (!change) throw fail("NOTHING_TO_REDO", "Nothing to redo");
    return this.outcome(this.apply(change, false));
  }

  rewindTo(changeId: string): HistoryOutcome {
    const target = this.target(changeId);
    let affected = 0;
    if (!target.undone) {
      for (const change of this.changes
        .filter((c) => !c.undone && c.sequence >= target.sequence)
        .sort((a, b) => b.sequence - a.sequence)) {
        affected += this.apply(change, true);
      }
    }
    return this.outcome(affected);
  }

  revertChange(changeId: string): HistoryOutcome {
    const target = this.target(changeId);
    if (target.undone) return this.outcome(0);
    for (const { cardId, before } of target.entries) {
      const other =
        before &&
        [...this.rows.values()].find(
          (r) =>
            r.id !== cardId &&
            printingKey(r) === printingKey(before) &&
            !target.entries.some((e) => e.cardId === r.id && !e.before),
        );
      if (other) {
        throw fail("CONFLICT_PRINTING", "Another row now holds the printing this change would put back", [
          { path: "existingId", code: "conflict", value: other.id },
        ]);
      }
    }
    const entries: Entry[] = [];
    for (const entry of target.entries) {
      const current = this.rows.get(entry.cardId) ?? null;
      const wanted = entry.before;
      if (current === wanted || (current && wanted && sameContent(current, wanted))) continue;
      if (wanted) this.rows.set(entry.cardId, { ...wanted, updatedAt: this.clock() });
      else this.rows.delete(entry.cardId);
      entries.push({ cardId: entry.cardId, before: current, after: this.rows.get(entry.cardId) ?? null });
    }
    this.record("REVERT", entries, null);
    return this.outcome(entries.length);
  }

  private target(changeId: string) {
    const target = this.changes.find((c) => c.id === changeId);
    if (!target) throw fail("NOT_FOUND", "This change is no longer in the history");
    return target;
  }

  private apply(change: StoredChange, undoing: boolean): number {
    let affected = 0;
    for (const entry of change.entries) {
      const state = undoing ? entry.before : entry.after;
      if (!state) {
        this.rows.delete(entry.cardId);
        affected++;
      }
    }
    for (const entry of change.entries) {
      const state = undoing ? entry.before : entry.after;
      if (state) {
        const current = this.rows.get(entry.cardId);
        this.rows.set(entry.cardId, {
          ...state,
          version: (current?.version ?? state.version) + 1,
          updatedAt: this.clock(),
        });
        affected++;
      }
    }
    change.undone = undoing;
    return affected;
  }

  private outcome(affected: number): HistoryOutcome {
    return { affected, history: this.history(MAX_CHANGES) };
  }

  private record(kind: ChangeKind, entries: Entry[], source: string | null): string | null {
    const effective = entries.filter(
      (e) => (e.before || e.after) && !(e.before && e.after && sameContent(e.before, e.after)),
    );
    if (!effective.length) return null;
    this.changes = this.changes.filter((c) => !c.undone);
    const sequence = Math.max(0, ...this.changes.map((c) => c.sequence)) + 1;
    const fields =
      kind === "UPDATE" || kind === "BULK_UPDATE"
        ? (["name", "quantity", "set", "rarity", "condition", "archetype", "priceCents", "comment"] as const)
            .filter((field) => effective.some((e) => e.before?.[field] !== e.after?.[field]))
            .map((field) => (field === "priceCents" ? "price" : field))
        : [];
    const names = [...new Set(effective.map((e) => (e.after ?? e.before)?.name ?? ""))].filter(Boolean);
    const id = newId();
    this.changes.push({
      id,
      kind,
      cardCount: effective.length,
      names: names.slice(0, NAMES_SHOWN),
      nameCount: names.length,
      source,
      fields,
      undone: false,
      createdAt: this.clock(),
      sequence,
      entries: effective,
    });
    this.changes = this.changes.filter((c) => c.sequence > sequence - MAX_CHANGES);
    return id;
  }

  // ── CSV (simulated files) ────────────────────────────────────────────────────────────────

  exportCsv(path: string): ExportOutcome {
    const header =
      "Quantity;Name;Passcode;Set;Rarity;Archetype;Condition;Language;FirstEdition;Price;Comment";
    const lines = [...this.rows.values()].map((r) =>
      [
        r.quantity,
        r.name,
        r.passcode,
        r.set,
        r.rarity,
        r.archetype ?? "",
        r.condition,
        r.language,
        r.firstEdition,
        (r.priceCents / 100).toFixed(2),
        r.comment ?? "",
      ].join(";"),
    );
    this.files.set(path, [header, ...lines].join("\n") + "\n");
    return { rows: lines.length };
  }

  importCsv(path: string, mode: ImportMode): ImportOutcome {
    const text = this.files.get(path);
    if (text === undefined) throw fail("FILE_IO", `File error: ${path} not found`);
    const [header, ...lines] = text.split(/\r?\n/).filter((line) => line.trim());
    if (!header) throw fail("CSV_EMPTY", "The file is empty");
    const columns = header.split(";").map((c) => c.trim().toLowerCase());
    const at = (cells: string[], name: string) => cells[columns.indexOf(name)]?.trim() ?? "";
    const cards = lines.map((line, i) => {
      const cells = line.split(";");
      const quantity = Number(at(cells, "quantity"));
      if (!Number.isInteger(quantity) || quantity < 1) {
        throw fail("CSV_INVALID_ROWS", `Nothing was imported. Invalid line ${i + 2}: quantity min`, [
          { path: "quantity", code: "min", line: i + 2 },
        ]);
      }
      return this.validate(
        {
          passcode: Number(at(cells, "passcode")),
          name: at(cells, "name"),
          language: at(cells, "language").toUpperCase() as UpsertCard["language"],
          quantity,
          set: at(cells, "set"),
          rarity: at(cells, "rarity").toUpperCase() as UpsertCard["rarity"],
          firstEdition: at(cells, "firstedition").toLowerCase() === "true",
          condition: at(cells, "condition").toUpperCase() as UpsertCard["condition"],
          archetype: blank(at(cells, "archetype")),
          priceCents: Math.round(Number(at(cells, "price").replace(",", ".")) * 100),
          comment: blank(at(cells, "comment")),
        },
        "",
      );
    });
    const removed: Entry[] = [];
    if (mode === "replace") {
      for (const row of this.rows.values()) removed.push({ cardId: row.id, before: row, after: null });
      this.rows.clear();
    }
    const day = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000000Z` : null);
    const dates = lines.map((line) => {
      const cells = line.split(";");
      return { created: day(at(cells, "created")), modified: day(at(cells, "modified")) };
    });
    const { entries } = this.mergeEntries(cards, dates);
    const changeId = this.record("IMPORT", [...removed, ...entries], path.split(/[\\/]/).pop() ?? path);
    this.touch();
    return { rows: cards.length, copies: cards.reduce((s, c) => s + c.quantity, 0), changeId };
  }

  // ── saved filters ────────────────────────────────────────────────────────────────────────

  listFilters(scope: FilterScope): SavedFilter[] {
    return this.filters.filter((f) => f.scope === scope);
  }

  saveFilter(request: SaveFilter): SavedFilter {
    const name = request.name.trim();
    if (!name || name.length > 60)
      throw fail("VALIDATION", "Invalid saved filter", [{ path: "name", code: "required" }]);
    const existing = this.filters.find(
      (f) => f.scope === request.scope && f.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      Object.assign(existing, { name, state: request.state });
      return { ...existing };
    }
    const created = {
      id: newId(),
      scope: request.scope,
      name,
      state: request.state,
      createdAt: this.clock(),
    };
    this.filters.push(created);
    return { ...created };
  }

  /** Every saved filter, all scopes (the settings file). */
  allFilters(): SavedFilter[] {
    return this.filters.map((f) => ({ ...f }));
  }

  /** Replaces every saved filter (importing a settings file). */
  replaceFilters(filters: Omit<SavedFilter, "id">[]): void {
    this.filters = filters.map((f) => ({ ...f, id: newId() }));
  }

  deleteFilter(id: string): SavedFilter {
    const filter = this.filters.find((f) => f.id === id);
    if (!filter) throw fail("NOT_FOUND", "This saved filter no longer exists");
    this.filters = this.filters.filter((f) => f.id !== id);
    return filter;
  }

  // ── internals ────────────────────────────────────────────────────────────────────────────

  private validate(
    card: UpsertCard,
    prefix: string,
  ): UpsertCard & { archetype: string | null; comment: string | null } {
    const normalised = {
      ...card,
      name: card.name.trim(),
      set: card.set.trim().toUpperCase(),
      archetype: blank(card.archetype),
      comment: blank(card.comment),
    };
    const fields: CoreError["fields"] = [];
    if (!(normalised.passcode > 0)) fields.push({ path: `${prefix}passcode`, code: "min" });
    if (!normalised.name) fields.push({ path: `${prefix}name`, code: "required" });
    if (!(normalised.quantity >= 1)) fields.push({ path: `${prefix}quantity`, code: "min" });
    if (!normalised.set) fields.push({ path: `${prefix}set`, code: "required" });
    else if (normalised.set.length > 8) fields.push({ path: `${prefix}set`, code: "max_length" });
    if (fields.length) throw fail("VALIDATION", fields.map((f) => `${f.path}: ${f.code}`).join("; "), fields);
    return normalised;
  }

  private checkBatch(field: string, length: number) {
    if (length < 1 || length > 500)
      throw fail("VALIDATION", `${field}: size`, [{ path: field, code: "size" }]);
  }

  private merge(cards: UpsertCard[], kind: ChangeKind, source: string | null) {
    const { results, entries } = this.mergeEntries(cards);
    this.touch();
    this.record(kind, entries, source);
    return results;
  }

  /** `dates`: a CSV row's « Created » / « Modified », kept for the copies it creates (migration). */
  private mergeEntries(
    cards: UpsertCard[],
    dates: ({ created: string | null; modified: string | null } | undefined)[] = [],
  ) {
    const now = this.clock();
    const results: { card: CollectionCard; merged: boolean }[] = [];
    const before = new Map<string, CollectionCard | null>();
    for (const [index, card] of cards.entries()) {
      const existing = [...this.rows.values()].find((r) => printingKey(r) === printingKey(card));
      let stored: CollectionCard;
      if (existing) {
        stored = {
          ...existing,
          quantity: existing.quantity + card.quantity,
          version: existing.version + 1,
          updatedAt: now,
        };
        if (!before.has(existing.id)) before.set(existing.id, existing);
      } else {
        stored = {
          id: newId(),
          passcode: card.passcode,
          name: card.name,
          language: card.language,
          quantity: card.quantity,
          set: card.set,
          rarity: card.rarity,
          firstEdition: card.firstEdition,
          condition: card.condition,
          archetype: card.archetype ?? null,
          priceCents: card.priceCents,
          comment: card.comment ?? null,
          version: 1,
          createdAt: dates[index]?.created ?? now,
          updatedAt: dates[index]?.modified ?? dates[index]?.created ?? now,
        };
        before.set(stored.id, null);
      }
      this.rows.set(stored.id, stored);
      results.push({ card: stored, merged: Boolean(existing) });
    }
    const entries: Entry[] = [...before].map(([cardId, previous]) => ({
      cardId,
      before: previous,
      after: this.rows.get(cardId) ?? null,
    }));
    return { results, entries };
  }

  private touch() {
    this.updatedAt = this.clock();
  }
}
