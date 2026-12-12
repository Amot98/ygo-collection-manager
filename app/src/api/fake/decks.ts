/**
 * The simulated decks: saved in memory, summarised with the deck builder's own rules (the core
 * applies the same ones in Rust), refused on structure only — as `crates/ygo-core/src/decks`.
 */
import type {
  AffectedDeck,
  CardLanguage,
  Deck_Serialize as Deck,
  DeckInput_Deserialize as DeckInput,
  DeckSheetInput_Deserialize as DeckSheetInput,
  DeckSummary_Serialize as DeckSummary,
  HandGroup,
} from "@/bindings";
import { CoreError } from "@/api/core";
import type { FakeDatabase } from "@/api/fake/database";
import {
  allCopies,
  allocateOwnership,
  genesysReport,
  validateDeck,
  valueCents,
  ZONE_MAX,
  ZONES,
  type CardMap,
} from "@/features/decks/rules";

const NAME_MAX = 64;
const SHEET_TEXT_MAX = 64;
const SHEET_ID_MAX = 10;
const HAND_GROUPS_MAX = 4;
const HAND_GROUP_NAME_MAX = 40;
const HAND_COUNT_MAX = 6;

/** A Dark Magician deck that is legal, a Blue-Eyes one that is too, and a draft short of 40. */
function sampleDecks(): Deck[] {
  const copies = (passcode: number, n: number) => Array<number>(n).fill(passcode);
  const legalMain = [
    ...copies(46986414, 3), // Dark Magician
    ...copies(38033121, 3), // Dark Magician Girl
    ...copies(14558127, 3), // Ash Blossom
    ...copies(70095154, 3), // Cyber Dragon
    ...copies(36996508, 3), // Kuriboh
    ...copies(27204311, 2), // Nibiru
    ...copies(40044918, 2), // Elemental HERO Stratos
    ...copies(46263076, 3), // Black Luster Soldier
    83764718, // Monster Reborn
    ...copies(5318639, 3), // Mystical Space Typhoon
    ...copies(73915051, 3), // Scapegoat
    ...copies(44095762, 3), // Mirror Force
    ...copies(10045474, 3), // Infinite Impermanence
    ...copies(74677422, 3), // Red-Eyes Black Dragon
    ...copies(10000000, 2), // Obelisk
  ];
  return [
    {
      id: "0193a3c4-0000-7000-8000-00000000d001",
      name: "Magicien Sombre — Héritage",
      cover: 38033121, // Dark Magician Girl
      main: legalMain,
      extra: [...copies(6983839, 2), 44508094, 23995346, 86066372, 63288573],
      side: [...copies(16178681, 2), 27204311],
      handGroups: [],
      createdAt: "2026-11-20T18:00:00.000000Z",
      updatedAt: "2026-11-29T21:12:00.000000Z",
    },
    {
      id: "0193a3c4-0000-7000-8000-00000000d002",
      name: "Yeux Bleus classique",
      cover: null,
      main: [...copies(89631139, 3), ...legalMain.slice(3, 40)],
      extra: copies(23995346, 2),
      side: [],
      handGroups: [],
      createdAt: "2026-11-10T18:00:00.000000Z",
      updatedAt: "2026-11-25T10:30:00.000000Z",
    },
    {
      id: "0193a3c4-0000-7000-8000-00000000d003",
      name: "Brouillon sans titre",
      cover: null,
      main: legalMain.slice(0, 23),
      extra: [],
      side: [],
      handGroups: [],
      createdAt: "2026-11-30T09:00:00.000000Z",
      updatedAt: "2026-11-30T09:40:00.000000Z",
    },
  ];
}

export class FakeDecks {
  private decks: Deck[];
  private sequence = 0;

  constructor(
    private readonly database: FakeDatabase,
    empty = false,
    private readonly lang: () => CardLanguage = () => "fr",
    /** The simulated computer's files, by path (shared with the collection's CSV). */
    private readonly files: Map<string, string> = new Map(),
  ) {
    this.decks = empty ? [] : sampleDecks();
    database.deckBanlistIssues = () => this.banlistIssues();
  }

  /** Every deck's banlist problems (forbidden cards, copies above their limit), by deck id. */
  banlistIssues(): Map<string, AffectedDeck> {
    const passcodes = [...new Set(this.decks.flatMap(allCopies))];
    const cards: CardMap = new Map(
      this.database.deckCards(passcodes.slice(0, 500), this.lang()).map((c) => [c.card.passcode, c]),
    );
    return new Map(
      this.decks.map((deck) => [
        deck.id,
        {
          id: deck.id,
          name: deck.name,
          issues: validateDeck(deck, cards).filter((i) => i.kind === "banned" || i.kind === "tooManyCopies"),
        },
      ]),
    );
  }

  get count(): number {
    return this.decks.length;
  }

  list(): DeckSummary[] {
    const passcodes = [...new Set(this.decks.flatMap(allCopies))];
    const cards: CardMap = new Map(
      this.database.deckCards(passcodes.slice(0, 500), this.lang()).map((c) => [c.card.passcode, c]),
    );
    const priced = this.database.prices.updatedAt != null;
    const genesysKnown = this.database.genesysDate() != null;
    return [...this.decks]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
      .map((deck) => {
        const report = genesysReport(deck, cards);
        const front =
          deck.cover !== null && allCopies(deck).includes(deck.cover)
            ? deck.cover
            : (allCopies(deck)[0] ?? null);
        return {
          id: deck.id,
          name: deck.name,
          createdAt: deck.createdAt,
          updatedAt: deck.updatedAt,
          counts: { main: deck.main.length, extra: deck.extra.length, side: deck.side.length },
          issues: validateDeck(deck, cards),
          coverPasscode: front,
          secondPasscode: [...deck.extra, ...deck.main].find((p) => p !== front) ?? null,
          owned: { owned: allocateOwnership(deck, cards).ownedCount, total: allCopies(deck).length },
          valueCents: priced ? valueCents(deck, cards) : null,
          genesysPoints: genesysKnown ? report.points : null,
          genesysForbidden: report.forbiddenCount,
        };
      });
  }

  get(id: string): Deck {
    const deck = this.decks.find((d) => d.id === id);
    if (!deck) throw new CoreError({ code: "NOT_FOUND", message: `No deck has the id ${id}`, fields: [] });
    return deck;
  }

  create(input: DeckInput, now: string): Deck {
    const valid = this.validated(input);
    this.sequence += 1;
    const deck: Deck = {
      id: `0193a3c4-0000-7000-8000-${(0xe000 + this.sequence).toString(16).padStart(12, "0")}`,
      ...valid,
      createdAt: now,
      updatedAt: now,
    };
    this.decks.push(deck);
    return deck;
  }

  update(id: string, input: DeckInput, now: string): Deck {
    const deck = this.get(id);
    Object.assign(deck, this.validated(input), { updatedAt: now });
    return deck;
  }

  duplicate(id: string, name: string, now: string): Deck {
    const { main, extra, side, cover, handGroups } = this.get(id);
    return this.create({ name: name.trim().slice(0, NAME_MAX), cover, main, extra, side, handGroups }, now);
  }

  delete(id: string): null {
    this.get(id);
    this.decks = this.decks.filter((d) => d.id !== id);
    return null;
  }

  readFile(path: string): string {
    const text = this.files.get(path);
    if (text === undefined) throw new CoreError({ code: "FILE_IO", message: "File not found", fields: [] });
    return text;
  }

  writeFile(path: string, text: string): null {
    this.files.set(path, text);
    return null;
  }

  /**
   * The tournament deck sheet (`crates/ygo-core/src/decks/sheet`): refused as the core refuses
   * it; the simulated PDF is the sheet's lines as text, `count name` under each section.
   */
  writeSheet(input: DeckSheetInput, path: string): null {
    const fields: { path: string; code: string; value?: string }[] = [];
    const texts: [string, string | undefined][] = [
      ["player.firstName", input.player.firstName],
      ["player.lastName", input.player.lastName],
      ["player.country", input.player.country],
      ["event", input.event],
    ];
    for (const [field, value] of texts)
      if ([...(value ?? "").trim()].length > SHEET_TEXT_MAX)
        fields.push({ path: field, code: "too_long", value: String(SHEET_TEXT_MAX) });
    const id = input.player.playerId.trim();
    if (id.length > SHEET_ID_MAX || !/^\d*$/.test(id))
      fields.push({ path: "player.playerId", code: "invalid", value: String(SHEET_ID_MAX) });
    const date = input.date?.trim();
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
      fields.push({ path: "date", code: "invalid", value: date });
    for (const zone of ZONES)
      if (input[zone].length > ZONE_MAX[zone])
        fields.push({ path: zone, code: "too_many", value: String(ZONE_MAX[zone]) });
    if (fields.length > 0)
      throw new CoreError({ code: "VALIDATION", message: "The deck sheet cannot be filled", fields });

    const cards = new Map(
      this.database
        .deckCards([...new Set([...input.main, ...input.extra, ...input.side])].slice(0, 500), input.language)
        .map((c) => [c.card.passcode, c.card]),
    );
    const sections: Record<"monsters" | "spells" | "traps" | "extra" | "side", Map<string, number>> = {
      monsters: new Map(),
      spells: new Map(),
      traps: new Map(),
      extra: new Map(),
      side: new Map(),
    };
    for (const zone of ZONES) {
      input[zone].forEach((passcode, i) => {
        const card = cards.get(passcode);
        if (!card) {
          fields.push({ path: `${zone}[${i}]`, code: "unknown_card", value: String(passcode) });
          return;
        }
        const section =
          zone !== "main"
            ? sections[zone]
            : card.frame === "SPELL"
              ? sections.spells
              : card.frame === "TRAP"
                ? sections.traps
                : sections.monsters;
        section.set(card.name, (section.get(card.name) ?? 0) + 1);
      });
    }
    const rows = input.language === "fr" ? 20 : 18;
    for (const [name, lines] of Object.entries(sections)) {
      const max = name === "extra" || name === "side" ? 15 : rows;
      if (lines.size > max) fields.push({ path: name, code: "too_many_lines", value: String(max) });
    }
    if (fields.length > 0)
      throw new CoreError({ code: "VALIDATION", message: "The deck does not fit the sheet", fields });
    const text = Object.entries(sections)
      .map(([name, lines]) => [`# ${name}`, ...[...lines].map(([card, n]) => `${n} ${card}`)].join("\n"))
      .join("\n");
    this.files.set(path, `%PDF deck sheet (${input.language})\n${text}\n`);
    return null;
  }

  private validated(input: DeckInput): Omit<Deck, "id" | "createdAt" | "updatedAt"> {
    const fields: { path: string; code: string; value?: string }[] = [];
    const name = input.name.trim();
    if (!name) fields.push({ path: "name", code: "required" });
    else if ([...name].length > NAME_MAX)
      fields.push({ path: "name", code: "too_long", value: String(NAME_MAX) });
    for (const zone of ZONES) {
      if (input[zone].length > ZONE_MAX[zone])
        fields.push({ path: zone, code: "too_many", value: String(ZONE_MAX[zone]) });
      input[zone].forEach((passcode, i) => {
        const frame = this.database.frameOf(passcode);
        if (frame === null)
          fields.push({ path: `${zone}[${i}]`, code: "unknown_card", value: String(passcode) });
        else if (frame === "TOKEN" || frame === "SKILL")
          fields.push({ path: `${zone}[${i}]`, code: "not_playable", value: String(passcode) });
      });
    }
    const cover = input.cover ?? null;
    if (cover !== null && ![...input.main, ...input.extra, ...input.side].includes(cover))
      fields.push({ path: "cover", code: "not_in_deck", value: String(cover) });
    const handGroups: HandGroup[] = (input.handGroups ?? []).map((g) => ({
      name: g.name.trim(),
      bound: g.bound,
      count: g.count,
      cards: [...g.cards],
    }));
    if (handGroups.length > HAND_GROUPS_MAX)
      fields.push({ path: "handGroups", code: "too_many", value: String(HAND_GROUPS_MAX) });
    handGroups.forEach((group, g) => {
      // A card may be in several groups, once in each.
      const seen = new Set<number>();
      if ([...group.name].length > HAND_GROUP_NAME_MAX)
        fields.push({ path: `handGroups[${g}].name`, code: "too_long", value: String(HAND_GROUP_NAME_MAX) });
      const least = group.bound === "exactly" ? 0 : 1;
      if (!Number.isInteger(group.count) || group.count < least || group.count > HAND_COUNT_MAX)
        fields.push({ path: `handGroups[${g}].count`, code: "invalid", value: String(group.count) });
      group.cards.forEach((passcode, i) => {
        const code = !input.main.includes(passcode) ? "not_in_main" : seen.has(passcode) ? "duplicate" : null;
        if (input.main.includes(passcode)) seen.add(passcode);
        if (code) fields.push({ path: `handGroups[${g}].cards[${i}]`, code, value: String(passcode) });
      });
    });
    if (fields.length)
      throw new CoreError({
        code: "VALIDATION",
        message: fields.map((f) => `${f.path}: ${f.code}`).join("; "),
        fields,
      });
    return {
      name,
      cover,
      main: [...input.main],
      extra: [...input.extra],
      side: [...input.side],
      handGroups,
    };
  }
}
