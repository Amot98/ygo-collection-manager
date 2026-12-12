/**
 * The simulated Database: search with the core's visible rules (passcode, the search syntax over the
 * English and requested-language names, exact quoted names, filters, set printings, ownership,
 * sort), card detail, sets, and imports that progress over time and report through the same
 * listener the real core's events feed.
 */
import type {
  CardDetail_Serialize as CardDetail,
  CardLanguage,
  CardSuggestion_Serialize as CardSuggestion,
  Card_Serialize as Card,
  DatabaseImportRequest,
  PriceImportRequest,
  DatabaseResults_Serialize as DatabaseResults,
  DatabaseQuery_Deserialize as DatabaseQuery,
  DatabaseStatus_Serialize as DatabaseStatus,
  DatabaseRarity,
  DeckCard_Serialize as DeckCard,
  AffectedDeck,
  ImportJob_Serialize as ImportJob,
  ImportKind,
  ImportStage,
  Language,
  PhotoCard_Serialize as PhotoCard,
  PhotoRecognition_Serialize as PhotoRecognition,
  PrintingInput,
  SetSummary_Serialize as SetSummary,
} from "@/bindings";
import { CoreError } from "@/api/core";
import { parseExactName } from "@/lib/exactName";
import type { FakeCollection } from "@/api/fake/collection";
import {
  SAMPLE_DATABASE,
  SAMPLE_GENESYS,
  SAMPLE_SETS,
  type FakeDatabaseCard,
} from "@/api/fake/databaseFixtures";
import { FakePrices } from "@/api/fake/prices";
import { cardPasses, readingMatcher, within } from "@/api/fake/assistant";
import { readSearch } from "@/api/fake/searchReading";
import { matches, parse } from "@/api/fake/searchSyntax";

/** The language a card code's letters give (`FR`, and `F` on the first European prints). */
const CODE_LANGUAGES: Record<string, Language> = {
  EN: "EN",
  E: "EN",
  FR: "FR",
  F: "FR",
  DE: "DE",
  G: "DE",
  IT: "IT",
  I: "IT",
  SP: "ES",
  S: "ES",
  PT: "PT",
  P: "PT",
};

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const fail = (code: CoreError["code"], message: string) => new CoreError({ code, message, fields: [] });

type Listener = (job: ImportJob) => void;
type Printing = [string, string, DatabaseRarity];
const samePrinting = (a: Printing, b: Printing) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

export class FakeDatabase {
  private cards: FakeDatabaseCard[];
  private sets: SetSummary[];
  private jobs: ImportJob[] = [];
  private listeners = new Set<Listener>();
  private running: Partial<Record<ImportKind, ImportJob>> = {};
  readonly prices: FakePrices;
  private lastFullImport: string | null;
  /** The Genesys point list (cards that cost points) and its date; `null`: never imported. */
  private genesys: Map<number, number>;
  private genesysImportedAt: string | null;
  /** Set by the simulated decks: every deck's banlist problems, by id. */
  deckBanlistIssues: () => Map<string, AffectedDeck> = () => new Map();
  /** The decks' banlist problems when each running Database import began, by job id. */
  private decksBefore = new Map<string, Map<string, AffectedDeck>>();

  constructor(
    private readonly collection: FakeCollection,
    empty = false,
    /** Milliseconds per simulated import step. */
    private readonly step = 400,
    /** No Genesys list imported yet (`genesys-missing`). */
    noGenesys = empty,
  ) {
    this.cards = empty ? [] : SAMPLE_DATABASE;
    this.sets = empty ? [] : SAMPLE_SETS;
    this.lastFullImport = empty ? null : "2026-11-28T20:14:00.000000Z";
    this.genesys = new Map(noGenesys ? [] : SAMPLE_GENESYS);
    this.genesysImportedAt = noGenesys ? null : "2026-12-01T08:00:00.000000Z";
    this.prices = new FakePrices(
      () => this.cards,
      () => this.sets,
      empty,
    );
    collection.priceOf = (set, passcode) => this.prices.market(set, passcode);
    collection.pricesUpdatedAt = () => this.prices.updatedAt;
    collection.cardOf = (passcode) => this.cards.find((c) => c.passcode === passcode) ?? null;
    collection.kindOf = (passcode) => {
      const card = this.cards.find((c) => c.passcode === passcode);
      return card ? { frame: card.frame, cardType: card.cardType, subtypes: card.subtypes } : null;
    };
    collection.snapshotDates = () => this.prices.dates;
    collection.trendsOf = (set, passcode) => this.prices.trends(set, passcode);
    collection.nameOf = (passcode, lang) => this.names(passcode, lang)?.name ?? null;
    // The sample Database prints only a few cards per set: the rest of each set is made up, so
    // completion looks like a real collection's — priced from 0,10 € up, one in nine unpriced.
    collection.setCatalog = () =>
      this.sets.map((set, index) => {
        const known = this.cards
          .filter((c) => c.printings.some(([code]) => code === set.code))
          .map((c) => c.passcode);
        const extra = Math.max(0, Math.min(set.totalCards, 12 + ((index * 7) % 40)) - known.length);
        return {
          code: set.code,
          name: set.name,
          releaseDate: set.releaseDate,
          passcodes: [...known, ...Array.from({ length: extra }, (_, i) => 90_000_000 + index * 1_000 + i)],
        };
      });
    collection.trendIn = (set, passcode) =>
      passcode < 90_000_000
        ? (this.prices.market(set, passcode)?.trendCents ?? null)
        : passcode % 9 === 0
          ? null
          : 10 + (passcode % 13) * 37;
  }

  // ── reading ──────────────────────────────────────────────────────────────────────────────

  status(): DatabaseStatus {
    return {
      sets: this.sets.length,
      cards: this.cards.length,
      lastFullImportAt: this.lastFullImport,
      lastFullImportDurationMs: this.lastFullImport ? 312_000 : null,
      genesysImportedAt: this.genesysImportedAt,
      genesysCards: this.genesys.size,
    };
  }

  listSets(): SetSummary[] {
    return this.sets;
  }

  archetypes(): string[] {
    return [...new Set(this.cards.flatMap((c) => (c.archetype ? [c.archetype] : [])))].sort();
  }

  search(query: DatabaseQuery): DatabaseResults {
    if (query.pageSize < 1 || query.pageSize > 100)
      throw fail("VALIDATION", "pageSize must be between 1 and 100");
    const f = query.filters ?? {};
    const chosenSet = f.set?.trim().toUpperCase() || null;
    if (!chosenSet && (f.rarity?.length ?? 0) > 0) {
      throw fail("VALIDATION", "the rarity filter needs a set");
    }
    // The assistant's request (D26): a set it names is the search's set, unless one is chosen.
    const ask = query.ask?.trim() || null;
    const reading = ask
      ? readSearch(ask, "DATABASE", (code) => this.sets.some((s) => s.code === code))
      : null;
    const askedSet =
      reading?.parts.flatMap((p) => (p.filter.kind === "set" ? p.filter.value : []))[0] ?? null;
    const set = chosenSet ?? askedSet;
    const none = {
      items: [],
      totalCount: 0,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: 0,
      reading,
    };
    const q = query.q?.trim() ?? "";
    if (/^\d+$/.test(q)) {
      const hit = this.cards.find((c) => c.passcode === Number(q));
      if (hit)
        return {
          items: [this.item(hit, query.lang, null)],
          totalCount: 1,
          page: 0,
          pageSize: 1,
          totalPages: 1,
          reading,
        };
    }
    const inner = q ? parseExactName(q) : null;
    const exact = inner ? fold(inner) : null;
    const parsed = q && !exact ? parse(q) : null;
    if (q && !exact && !parsed) return none;

    const names = (c: FakeDatabaseCard) => [c.name, ...(query.lang === "fr" && c.nameFr ? [c.nameFr] : [])];
    const textMatches = (c: FakeDatabaseCard) =>
      !q ||
      (exact
        ? names(c).some((n) => fold(n) === exact)
        : parsed !== null && names(c).some((n) => matches(parsed, n)));
    const inList = <T>(list: T[] | undefined, value: T) => !list?.length || list.includes(value);
    const range = (value: number | null, min?: number | null, max?: number | null) =>
      (min == null && max == null) ||
      (value != null && (min == null || value >= min) && (max == null || value <= max));

    type Hit = {
      card: FakeDatabaseCard;
      printing: { set: string; number: string; rarities: string[] } | null;
    };
    let hits: Hit[] = this.cards
      .filter(
        (c) =>
          textMatches(c) &&
          inList(f.limit, c.limit) &&
          inList(f.frame, c.frame) &&
          inList(f.attribute, c.attribute ?? undefined) &&
          inList(f.cardType, c.cardType ?? undefined) &&
          inList(f.archetype, c.archetype ?? "") &&
          (!f.subtype?.length || f.subtype.some((s) => c.subtypes.includes(s))) &&
          (f.extra == null || c.extra === f.extra) &&
          range(c.level, f.minLevel, f.maxLevel) &&
          // « ? » (-1) is in no ATK or DEF range, as in the core.
          (f.minAtk == null && f.maxAtk == null
            ? true
            : (c.atk ?? -1) >= 0 && range(c.atk, f.minAtk, f.maxAtk)) &&
          (f.minDef == null && f.maxDef == null
            ? true
            : (c.def ?? -1) >= 0 && range(c.def, f.minDef, f.maxDef)),
      )
      .map((card) => ({ card, printing: null }));
    // Without a set, ownership counts every printing (the deck builder's « Possédées uniquement »).
    if (!set && f.ownership === "owned") hits = hits.filter((h) => this.owned(h.card.passcode, null) > 0);
    if (!set && f.ownership === "missing") hits = hits.filter((h) => this.owned(h.card.passcode, null) === 0);

    if (set) {
      hits = hits.flatMap(({ card }) => {
        const numbers = new Map<string, string[]>();
        for (const [s, number, rarity] of card.printings) {
          if (s === set) numbers.set(number, [...(numbers.get(number) ?? []), rarity]);
        }
        return [...numbers].map(([number, rarities]) => ({ card, printing: { set, number, rarities } }));
      });
      if (f.rarity?.length)
        hits = hits.filter((h) => h.printing?.rarities.some((r) => f.rarity?.includes(r as never)));
      if (f.ownership === "owned") hits = hits.filter((h) => this.owned(h.card.passcode, set) > 0);
      if (f.ownership === "missing") hits = hits.filter((h) => this.owned(h.card.passcode, set) === 0);
    }

    // The request narrows what the search and the filters found (`database/ask.rs`).
    if (reading && ask) {
      const owned = (h: Hit) => this.owned(h.card.passcode, set);
      const asked = readingMatcher<Hit>(
        reading,
        ask,
        (filter, h) => {
          switch (filter.kind) {
            case "rarity":
              return h.printing
                ? h.printing.rarities.some((r) => filter.value.includes(r as never))
                : h.card.printings.some(([, , r]) => filter.value.includes(r as never));
            case "price":
            case "market": {
              const trend = this.prices.best([h.card.passcode], set)[0]?.trendCents ?? null;
              return trend != null && within(trend, filter.value);
            }
            case "quantity":
              return within(owned(h), filter.value);
            case "ownership":
              return filter.value === "missing" ? owned(h) === 0 : owned(h) > 0;
            case "set":
            case "language":
            case "condition":
            case "edition":
              return true;
            default:
              return cardPasses(filter, h.card);
          }
        },
        (h) => names(h.card),
      );
      if (!asked) return none;
      hits = hits.filter(asked);
    }
    // Its own relevance orders first by default: the cards its whole text names.
    const askedNames = ask && !query.sort?.length ? parse(ask) : null;
    const relevance = (h: Hit) => (askedNames && names(h.card).some((n) => matches(askedNames, n)) ? 0 : 1);

    const displayName = (c: FakeDatabaseCard) => fold(query.lang === "fr" && c.nameFr ? c.nameFr : c.name);
    const keys = query.sort ?? [];
    hits.sort((a, b) => {
      if (relevance(a) !== relevance(b)) return relevance(a) - relevance(b);
      for (const { field, direction } of keys) {
        const value = (c: FakeDatabaseCard) =>
          ({ NAME: displayName(c), ARCHETYPE: c.archetype, LEVEL: c.level, ATK: c.atk, DEF: c.def })[field];
        const [x, y] = [value(a.card), value(b.card)];
        if (x === y) continue;
        // Absent last either way, as in the core; an ATK or DEF of « ? » (-1) just before.
        const last = (v: typeof x) =>
          v == null ? 2 : typeof v === "number" && v < 0 && field !== "LEVEL" ? 1 : 0;
        if (last(x) !== last(y)) return last(x) - last(y);
        if (x == null || y == null) continue;
        return (x < y ? -1 : 1) * (direction === "desc" ? -1 : 1);
      }
      if (!keys.length && set && !q)
        return (a.printing?.number ?? "").localeCompare(b.printing?.number ?? "");
      if (!keys.length) return displayName(a.card).localeCompare(displayName(b.card));
      return a.card.passcode - b.card.passcode;
    });

    const page = hits.slice(query.page * query.pageSize, (query.page + 1) * query.pageSize);
    return {
      items: page.map((h) => this.item(h.card, query.lang, h.printing as never, set)),
      totalCount: hits.length,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.ceil(hits.length / query.pageSize),
      reading,
    };
  }

  autocomplete(q: string, lang: CardLanguage, limit: number): CardSuggestion[] {
    if (limit < 1 || limit > 20) throw fail("VALIDATION", "limit must be between 1 and 20");
    return this.search({ q, lang, page: 0, pageSize: limit }).items.map((item) => ({
      passcode: item.card.passcode,
      name: item.card.name,
      frame: item.card.frame,
      attribute: item.card.attribute,
      cardType: item.card.cardType,
      printingsCount: item.printingsCount,
      owned: item.owned,
    }));
  }

  /**
   * A « photo » read by its file name, the web build having no OCR: a card code in it
   * (`SDY-FR006.jpg`) is read as on the card; eight digits (`photo-46986414.jpg`), as its passcode;
   * `illisible` in it, a photo that does not open; anything else shows no card.
   */
  recognizePhoto(path: string, lang: CardLanguage): PhotoRecognition {
    const file = path.split(/[\\/]/).pop() ?? path;
    if (/illisible|unreadable/i.test(file)) throw fail("PHOTO_UNREADABLE", "The photo could not be opened");
    const firstEdition = /1st|1re/i.test(file);
    const code = /(?:^|[^A-Z0-9])([A-Z0-9]{2,5})-([A-Z]{0,2})(\d{3})/i.exec(file);
    if (code) {
      const [, set = "", letters = "", number = ""] = code.map((part) => part.toUpperCase());
      const card = this.cards.find((c) => c.printings.some(([s, n]) => s === set && n === number));
      if (card) {
        const found: PhotoCard = {
          passcode: card.passcode,
          name: this.toCard(card, lang).name,
          foundBy: "CODE",
          language: CODE_LANGUAGES[letters] ?? null,
          set,
          number,
        };
        return { cards: [found], firstEdition };
      }
    }
    const passcode = /\d{8}/.exec(file);
    const card = passcode ? this.cards.find((c) => c.passcode === Number(passcode[0])) : undefined;
    if (!card) return { cards: [], firstEdition: false };
    const sets = [...new Set(card.printings.map(([s, n]) => `${s} ${n}`))];
    const [set, number] = sets.length === 1 ? (sets[0]?.split(" ") ?? []) : [];
    return {
      cards: [
        {
          passcode: card.passcode,
          name: this.toCard(card, lang).name,
          foundBy: "PASSCODE",
          language: null,
          set: set ?? null,
          number: number ?? null,
        },
      ],
      firstEdition,
    };
  }

  card(passcode: number, lang: CardLanguage): CardDetail {
    const card = this.cards.find((c) => c.passcode === passcode);
    if (!card) throw fail("NOT_FOUND", "This card is not in the database");
    const release = (code: string) => this.sets.find((s) => s.code === code)?.releaseDate ?? null;
    const shown =
      (added: boolean) =>
      ([set, number, rarity]: Printing) => ({
        set,
        setName: this.sets.find((s) => s.code === set)?.name ?? set,
        releaseDate: release(set),
        number,
        rarity,
        added,
      });
    const newestFirst = (a: { releaseDate: string | null }, b: { releaseDate: string | null }) =>
      (b.releaseDate ?? "").localeCompare(a.releaseDate ?? "");
    const removed = this.corrections(passcode, "REMOVE");
    return {
      card: this.toCard(card, lang),
      printings: [
        ...card.printings.filter((p) => !removed.some((r) => samePrinting(r, p))).map(shown(false)),
        ...this.corrections(passcode, "ADD").map(shown(true)),
      ].sort(newestFirst),
      removedPrintings: removed.map(shown(false)).sort(newestFirst),
      ownership: this.collection.ownership([passcode])[0] ?? { passcode, totalQuantity: 0, copies: [] },
    };
  }

  /**
   * The user's corrections to the printings (`database/corrections.rs`), by printing key; kept
   * apart from the shared fixtures, which other simulated cores read.
   */
  private printingCorrections = new Map<
    string,
    { passcode: number; printing: Printing; action: "ADD" | "REMOVE" }
  >();

  private corrections(passcode: number, action: "ADD" | "REMOVE"): Printing[] {
    return [...this.printingCorrections.values()]
      .filter((c) => c.passcode === passcode && c.action === action)
      .map((c) => c.printing);
  }

  addPrinting(input: PrintingInput): null {
    const { passcode, printing, key } = this.checkPrinting(input);
    const card = this.cards.find((c) => c.passcode === passcode);
    if (!card) throw fail("NOT_FOUND", "This card is not in the database");
    if (!this.sets.some((s) => s.code === printing[0]))
      throw new CoreError({
        code: "VALIDATION",
        message: "No set has this code",
        fields: [{ path: "setCode", code: "unknown_value", value: printing[0] }],
      });
    const current = this.printingCorrections.get(key);
    if (current?.action === "REMOVE") {
      this.printingCorrections.delete(key);
      return null;
    }
    if (current || card.printings.some((p) => samePrinting(p, printing)))
      throw new CoreError({
        code: "VALIDATION",
        message: "The card already has this printing",
        fields: [{ path: "number", code: "taken", value: printing[1] }],
      });
    refuseUnknown(printing[2]);
    this.printingCorrections.set(key, { passcode, printing, action: "ADD" });
    return null;
  }

  removePrinting(input: PrintingInput): null {
    const { passcode, printing, key } = this.checkPrinting(input);
    const current = this.printingCorrections.get(key);
    if (current?.action === "ADD") this.printingCorrections.delete(key);
    else if (current) return null;
    else if (
      this.cards.find((c) => c.passcode === passcode)?.printings.some((p) => samePrinting(p, printing))
    )
      this.printingCorrections.set(key, { passcode, printing, action: "REMOVE" });
    else throw fail("NOT_FOUND", "The card has no such printing");
    return null;
  }

  /** Every correction, as the backup's corrections file lists them. */
  printingCorrectionList() {
    return [...this.printingCorrections.values()].map(
      ({ passcode, printing: [setCode, number, rarity], action }) => ({
        passcode,
        setCode,
        number,
        rarity,
        action,
      }),
    );
  }

  /** The corrections of a restored `ygo-corrections.json`, over the stored ones. */
  restorePrintings(
    corrections: {
      passcode: number;
      setCode: string;
      number: string;
      rarity: DatabaseRarity;
      action: string;
    }[],
  ) {
    let restored = 0;
    for (const c of corrections) {
      if (c.action !== "REMOVE" && (c.action !== "ADD" || c.rarity === "UNKNOWN")) continue;
      const { passcode, printing, key } = this.checkPrinting(c);
      this.printingCorrections.set(key, { passcode, printing, action: c.action });
      restored += 1;
    }
    return restored;
  }

  /** Upstream's `UNKNOWN` printings (a note where the rarity goes) can be removed and restored. */
  private checkPrinting(input: PrintingInput) {
    const setCode = input.setCode.trim().toUpperCase();
    const raw = input.number.trim();
    const number = (raw.includes("-") ? raw.slice(raw.indexOf("-") + 1) : raw)
      .replace(/^[A-Za-z]+/, "")
      .toUpperCase();
    const fields = [
      ...(setCode ? [] : [{ path: "setCode", code: "required" }]),
      ...(number ? [] : [{ path: "number", code: "required" }]),
    ];
    if (fields.length > 0) throw new CoreError({ code: "VALIDATION", message: "Invalid printing", fields });
    const printing: Printing = [setCode, number, input.rarity];
    return { passcode: input.passcode, printing, key: `${input.passcode} ${printing.join(" ")}` };
  }

  private owned(passcode: number, set: string | null) {
    const [ownership] = this.collection.ownership([passcode]);
    return (ownership?.copies ?? []).filter((c) => !set || c.set === set).reduce((s, c) => s + c.quantity, 0);
  }

  private toCard(c: FakeDatabaseCard, lang: CardLanguage): Card {
    return {
      passcode: c.passcode,
      name: lang === "fr" && c.nameFr ? c.nameFr : c.name,
      description: c.description,
      pendulumText: c.pendulumText,
      frame: c.frame,
      attribute: c.attribute,
      cardType: c.cardType,
      subtypes: c.subtypes,
      level: c.level,
      atk: c.atk,
      def: c.def,
      limit: c.limit,
      extra: c.extra,
      pendulum: c.frame === "PENDULUM",
      archetype: c.archetype,
      genesysPoints: this.genesys.get(c.passcode) ?? 0,
    };
  }

  /** The cards behind these passcodes, each once, in request order; unknown ones left out. */
  deckCards(passcodes: number[], lang: CardLanguage): DeckCard[] {
    if (passcodes.length > 500) throw fail("VALIDATION", "passcodes: at most 500");
    return [...new Set(passcodes)].flatMap((passcode) => {
      const card = this.cards.find((c) => c.passcode === passcode);
      if (!card) return [];
      return [
        {
          card: this.toCard(card, lang),
          owned: this.owned(passcode, null),
          priceCents: this.prices.best([passcode], null)[0]?.trendCents ?? null,
        },
      ];
    });
  }

  /** A card's names (in `lang`, and English) and frame; `null`: the Database does not hold it. */
  names(
    passcode: number,
    lang: CardLanguage,
  ): { name: string; englishName: string; frame: Card["frame"] } | null {
    const card = this.cards.find((c) => c.passcode === passcode);
    if (!card) return null;
    return { name: this.toCard(card, lang).name, englishName: card.name, frame: card.frame };
  }

  /** A set's name in the Database; `null`: unknown set. */
  setName(code: string): string | null {
    return this.sets.find((s) => s.code === code)?.name ?? null;
  }

  /** The card's frame; `null`: the Database does not hold it. */
  frameOf(passcode: number): Card["frame"] | null {
    return this.cards.find((c) => c.passcode === passcode)?.frame ?? null;
  }

  /** When the Genesys list was imported; `null`: never. */
  genesysDate(): string | null {
    return this.genesysImportedAt;
  }

  private item(
    c: FakeDatabaseCard,
    lang: CardLanguage,
    printing: DatabaseResults["items"][number]["printing"],
    set: string | null = null,
  ) {
    return {
      card: this.toCard(c, lang),
      // The user's corrections applied, as the core counts `set_cards`.
      printingsCount:
        c.printings.length +
        this.corrections(c.passcode, "ADD").length -
        this.corrections(c.passcode, "REMOVE").length,
      printing,
      owned: this.owned(c.passcode, set),
      price: this.prices.best([c.passcode], set)[0] ?? null,
    };
  }

  // ── imports ──────────────────────────────────────────────────────────────────────────────

  onJob(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  listJobs(kind: ImportKind | null): ImportJob[] {
    return this.jobs.filter((j) => !kind || j.kind === kind).map((j) => structuredClone(j));
  }

  startImport(request: DatabaseImportRequest, { fail: failing = false } = {}): ImportJob {
    if (this.running.DATABASE) throw fail("IMPORT_RUNNING", "An import of this kind is already running");
    if (request.scope === "SET" && !request.setCode?.trim()) throw fail("VALIDATION", "setCode: required");
    if (request.scope === "CARD" && !request.passcode) throw fail("VALIDATION", "passcode: required");
    const stages: ImportStage[] =
      request.scope === "BANLIST"
        ? ["BANLIST"]
        : request.scope === "GENESYS"
          ? ["GENESYS"]
          : ["SETS", "CARDS", "TRANSLATIONS", "IMAGES"];
    const job: ImportJob = {
      id: `job-${Date.now().toString(36)}`,
      kind: "DATABASE",
      status: "RUNNING",
      scope: request.scope,
      setCode: request.setCode?.trim().toUpperCase() ?? null,
      passcode: request.passcode ?? null,
      force: request.force ?? false,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      durationMs: null,
      error: null,
      cancelRequested: false,
      stages: stages.map((stage) => ({
        stage,
        status: "PENDING",
        startedAt: null,
        finishedAt: null,
        total: 0,
        done: 0,
        counts: {},
      })),
      affectedDecks: [],
    };
    this.jobs.unshift(job);
    this.jobs = this.jobs.slice(0, 20);
    this.running.DATABASE = job;
    if (request.scope !== "GENESYS") this.decksBefore.set(job.id, this.deckBanlistIssues());
    this.advance(job, 0, 0, failing);
    return structuredClone(job);
  }

  importPrices(request: PriceImportRequest): ImportJob {
    const slots: [keyof PriceImportRequest, string][] = [
      ["priceGuidePath", "PRICE_GUIDE"],
      ["singlesPath", "SINGLES"],
      ["nonSinglesPath", "NON_SINGLES"],
    ];
    for (const [slot, expected] of slots) {
      const { kind } = this.prices.inspect(request[slot]);
      if (kind !== expected) {
        throw new CoreError({
          code: "PRICE_FILE_WRONG_KIND",
          message: `This is the ${kind} file, not the ${expected} file`,
          fields: [{ path: slot.replace("Path", ""), code: "wrong_kind", value: kind }],
        });
      }
    }
    if (this.running.PRICES) throw fail("IMPORT_RUNNING", "An import of this kind is already running");
    const job = this.newJob("PRICES", null, ["EXPANSIONS", "PRODUCTS", "PRICES"]);
    this.running.PRICES = job;
    this.advance(job, 0, 0, false);
    return structuredClone(job);
  }

  /** Cardmarket's three files downloaded, then imported (D17). */
  downloadPrices({ fail: failing = false } = {}): ImportJob {
    if (this.running.PRICES) throw fail("IMPORT_RUNNING", "An import of this kind is already running");
    const job = this.newJob("PRICES", null, ["DOWNLOAD", "EXPANSIONS", "PRODUCTS", "PRICES"]);
    this.running.PRICES = job;
    this.advance(job, 0, 0, failing);
    return structuredClone(job);
  }

  private newJob(kind: ImportKind, scope: ImportJob["scope"], stages: ImportStage[]): ImportJob {
    const job: ImportJob = {
      id: `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      status: "RUNNING",
      scope,
      setCode: null,
      passcode: null,
      force: false,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      durationMs: null,
      error: null,
      cancelRequested: false,
      stages: stages.map((stage) => ({
        stage,
        status: "PENDING",
        startedAt: null,
        finishedAt: null,
        total: 0,
        done: 0,
        counts: {},
      })),
      affectedDecks: [],
    };
    this.jobs.unshift(job);
    this.jobs = this.jobs.slice(0, 20);
    return job;
  }

  cancel(jobId: string): ImportJob {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) throw fail("NOT_FOUND", "This import is no longer listed");
    if (job.stages.some((s) => s.stage === "PRICES" && s.status === "RUNNING"))
      throw fail(
        "IMPORT_NOT_CANCELLABLE",
        "The prices are being written; this import can no longer be stopped",
      );
    if (job.status === "RUNNING") job.cancelRequested = true;
    this.publish(job);
    return structuredClone(job);
  }

  /** One simulated step: four ticks per stage, then the next stage. */
  private advance(job: ImportJob, stageIndex: number, tick: number, failing: boolean) {
    const stage = job.stages[stageIndex];
    if (!stage) return this.finish(job, "COMPLETED", null);
    if (job.cancelRequested) return this.finish(job, "CANCELLED", null);
    const now = new Date().toISOString();
    if (tick === 0) {
      stage.status = "RUNNING";
      stage.startedAt = now;
      stage.total =
        stage.stage === "SETS"
          ? this.sets.length || SAMPLE_SETS.length
          : stage.stage === "DOWNLOAD"
            ? 3
            : SAMPLE_DATABASE.length;
    }
    if (failing && stage.stage === "TRANSLATIONS") {
      return this.finish(job, "FAILED", "Translation database fetch failed: connection reset");
    }
    if (failing && stage.stage === "DOWNLOAD") {
      return this.finish(
        job,
        "FAILED",
        "Upstream returned 503 Service Unavailable for https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_3.json",
      );
    }
    stage.done = Math.min(stage.total, Math.round(((tick + 1) / 4) * stage.total));
    const outcome =
      {
        SETS: "written",
        CARDS: "indexed",
        TRANSLATIONS: "translated",
        IMAGES: "downloaded",
        BANLIST: "unchanged",
        DOWNLOAD: "files",
        EXPANSIONS: "resolved",
        PRODUCTS: "matched",
        PRICES: "written",
        GENESYS: "listed",
      }[stage.stage as string] ?? "done";
    stage.counts = { [outcome]: stage.done };
    if (tick === 3) {
      stage.status = "COMPLETED";
      stage.finishedAt = now;
    }
    this.publish(job);
    setTimeout(
      () => this.advance(job, tick === 3 ? stageIndex + 1 : stageIndex, tick === 3 ? 0 : tick + 1, failing),
      this.step,
    );
  }

  private finish(job: ImportJob, status: ImportJob["status"], error: string | null) {
    const now = new Date().toISOString();
    for (const stage of job.stages) {
      if (stage.status === "PENDING") stage.status = "SKIPPED";
      else if (stage.status === "RUNNING") {
        stage.status = status;
        stage.finishedAt = now;
      }
    }
    Object.assign(job, {
      status,
      error,
      finishedAt: now,
      durationMs: Date.now() - Date.parse(job.startedAt),
    });
    if (status === "COMPLETED" && job.kind === "PRICES") this.prices.addSnapshot(now.replace("Z", "000Z"));
    if (status === "COMPLETED" && job.scope === "GENESYS") {
      this.genesys = new Map(SAMPLE_GENESYS);
      this.genesysImportedAt = now.replace("Z", "000Z");
    }
    if (status === "COMPLETED" && job.scope === "DATABASE") {
      this.cards = SAMPLE_DATABASE;
      this.sets = SAMPLE_SETS;
      this.lastFullImport = now.replace("Z", "000Z");
    }
    // The simulated banlist update limits Ash Blossom, which the sample decks play three of.
    if (status === "COMPLETED" && job.scope === "BANLIST") {
      this.cards = this.cards.map((c) => (c.passcode === ASH_BLOSSOM ? { ...c, limit: 1 } : c));
    }
    const before = this.decksBefore.get(job.id);
    if (before) {
      this.decksBefore.delete(job.id);
      job.affectedDecks = newlyIllegal(before, this.deckBanlistIssues());
    }
    this.running = { ...this.running, [job.kind]: undefined };
    this.publish(job);
  }

  private publish(job: ImportJob) {
    for (const listener of this.listeners) listener(structuredClone(job));
  }
}

const ASH_BLOSSOM = 14558127;

/** The decks with a banlist problem they did not have before, by name (`decks::newly_illegal`). */
function newlyIllegal(before: Map<string, AffectedDeck>, after: Map<string, AffectedDeck>): AffectedDeck[] {
  return [...after.values()]
    .flatMap((deck) => {
      const old = before.get(deck.id);
      if (!old) return [];
      const known = new Set(old.issues.map((i) => JSON.stringify(i)));
      const issues = deck.issues.filter((i) => !known.has(JSON.stringify(i)));
      return issues.length ? [{ ...deck, issues }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }) || a.id.localeCompare(b.id));
}

/** The user adds a printing at a rarity: `UNKNOWN` is not one. */
function refuseUnknown(rarity: DatabaseRarity) {
  if (rarity === "UNKNOWN")
    throw new CoreError({
      code: "VALIDATION",
      message: "Invalid printing",
      fields: [{ path: "rarity", code: "unknown_value", value: rarity }],
    });
}
