/**
 * The search assistant's reading, as the core does it (`crates/ygo-core/src/search_reading`):
 * a request in everyday French or English read into filters, by rules R1–R5 (docs/ARCHITECTURE.md
 * D26). The words are the core's own: `lexicon.generated.json` is written by `cargo test -p ygo`.
 * `searchReading.test.ts` replays the core's table of cases, so the two readings cannot drift.
 */
import type {
  Bounds_Serialize as Bounds,
  FilterScope,
  Frame,
  ReadFilter_Serialize as ReadFilter,
  ReadPart_Serialize as ReadPart,
  SearchReading_Serialize as SearchReading,
} from "@/bindings";
import lexiconData from "@/api/fake/lexicon.generated.json";

type Cmp = "gt" | "ge" | "lt" | "le" | "eq";
type Measure = "level" | "rank" | "linkRating" | "atk" | "def" | "price" | "market" | "copies";
type Cue =
  | "frame"
  | "attribute"
  | "type"
  | "subtype"
  | "limit"
  | "condition"
  | "language"
  | "rarity"
  | "set"
  | "edition";
type Meaning =
  | { kind: "frame"; value: Frame }
  | { kind: "monsterFrames" | "normal" | "ritual" | "pendulum" | "negation" | "filler" }
  | {
      kind: "attribute" | "cardType" | "subtype" | "language" | "condition" | "rarity" | "edition";
      value: string;
    }
  | { kind: "limit" | "copies"; value: number }
  | { kind: "ownership"; value: "any" | "owned" | "missing" }
  | { kind: "cue"; value: Cue };

type Entry = { words: string[]; code: string | null; meaning: Meaning };
type MeasureEntry = { words: string[]; measure: Measure; postfixOnly: boolean };
type Phrase = { words: string[]; cmp: Cmp };
const LEXICON = lexiconData as unknown as {
  entries: Entry[];
  measures: MeasureEntry[];
  comparatives: Phrase[];
  suffixes: Phrase[];
};

const MONSTER_FRAMES: Frame[] = [
  "NORMAL",
  "EFFECT",
  "RITUAL",
  "FUSION",
  "SYNCHRO",
  "XYZ",
  "LINK",
  "PENDULUM",
];
const SPELL_PROPERTIES: readonly string[] = ["CONTINUOUS", "EQUIP", "QUICK_PLAY", "FIELD", "COUNTER"];

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const isAlnum = (c: string) => /^[\p{L}\p{N}]$/u.test(c);
const isSpace = (c: string) => /^\s$/u.test(c);
const isDigit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9";
const chars = (text: string) => [...text].length;

type Tok =
  | { kind: "word"; word: string }
  | { kind: "num"; value: number }
  | { kind: "op"; cmp: Cmp }
  | { kind: "euro" | "plus" | "dash" | "times" };
type Token = { tok: Tok; start: number; end: number; seg: number; stretch: number };
type SegKind = "run" | "or" | "protected" | "negated";
type Seg = { kind: SegKind; start: number; end: number };
type Use = { kind: "name" } | { kind: "filler" } | { kind: "part"; index: number };
type State = "applied" | "elsewhere" | "gone";
type Bound =
  | { kind: "exact"; value: number }
  | { kind: "compare"; cmp: Cmp; value: number }
  | { kind: "range"; a: number; b: number };
type Found = {
  first: number;
  last: number;
  span: [number, number];
  meaning: Meaning | null;
  filter: ReadFilter | null;
  only: boolean;
  generic: boolean;
  allMonsters: boolean;
  group: [number, number] | null;
  state: State;
};
type Matched =
  | {
      kind: "part";
      end: number;
      meaning: Meaning | null;
      filter: ReadFilter | null;
      only: boolean;
      generic: boolean;
    }
  | { kind: "filler"; end: number }
  | { kind: "negation"; end: number };

const NAME: Use = { kind: "name" };
const FILLER: Use = { kind: "filler" };
const sameUse = (a: Use | undefined, b: Use) =>
  a !== undefined && a.kind === b.kind && (a.kind !== "part" || b.kind !== "part" || a.index === b.index);

/** Reads `text` in `space`; `isSet` says whether a code in capitals is a known set code. */
export function readSearch(
  text: string,
  space: FilterScope,
  isSet: (code: string) => boolean,
): SearchReading {
  const reader = new Reader(text, space, isSet);
  reader.scan();
  reader.settle();
  return reader.output();
}

class Reader {
  private segs: Seg[];
  private segTokens: [number, number][] = [];
  private toks: Token[] = [];
  private uses: Use[];
  private found: Found[] = [];
  private unread: [number, number][] = [];

  constructor(
    private readonly text: string,
    private readonly space: FilterScope,
    private readonly isSet: (code: string) => boolean,
  ) {
    this.segs = segments(text);
    let stretch = 0;
    this.segs.forEach((seg, index) => {
      const first = this.toks.length;
      if (seg.kind === "run") {
        for (const [tok, start, end] of runTokens(text, seg.start, seg.end))
          this.toks.push({ tok, start, end, seg: index, stretch });
      } else stretch++;
      this.segTokens.push([first, this.toks.length]);
    });
    this.uses = this.toks.map(() => NAME);
  }

  // ── tokens ─────────────────────────────────────────────────────────────────────────────────

  private raw(i: number) {
    const t = this.toks[i];
    return t ? this.text.slice(t.start, t.end) : "";
  }

  private word(i: number): string | null {
    const t = this.toks[i]?.tok;
    return t?.kind === "word" ? t.word : null;
  }

  private same(i: number, j: number) {
    return j < this.toks.length && this.toks[i]?.stretch === this.toks[j]?.stretch;
  }

  private at(from: number, k: number): Tok | null {
    return this.same(from, k) ? (this.toks[k]?.tok ?? null) : null;
  }

  private wordIn(from: number, k: number, words: string[]) {
    const w = this.word(k);
    return this.same(from, k) && w !== null && words.includes(w);
  }

  private wordsAt(i: number, words: string[], plural: boolean) {
    return (
      words.length > 0 &&
      words.every((expected, k) => {
        const w = this.word(i + k);
        return this.same(i, i + k) && w !== null && (w === expected || (plural && pluralOf(w, expected)));
      })
    );
  }

  private span(first: number, last: number): [number, number] {
    return [this.toks[first]?.start ?? 0, this.toks[last - 1]?.end ?? 0];
  }

  // ── matching ───────────────────────────────────────────────────────────────────────────────

  private lexiconAt(i: number, anyCase: boolean, accept: (m: Meaning) => boolean) {
    let best: { len: number; meaning: Meaning; generic: boolean } | null = null;
    for (const entry of LEXICON.entries) {
      if (!accept(entry.meaning)) continue;
      let len: number;
      if (entry.code !== null) {
        const raw = this.raw(i);
        const ok =
          this.word(i) !== null &&
          (raw === entry.code ||
            raw === entry.code.toUpperCase() ||
            (anyCase && raw.toUpperCase() === entry.code.toUpperCase()));
        if (!ok) continue;
        len = 1;
      } else {
        const plural = !["filler", "negation", "cue"].includes(entry.meaning.kind);
        if (!this.wordsAt(i, entry.words, plural)) continue;
        len = entry.words.length;
      }
      if (!best || len > best.len)
        best = { len, meaning: entry.meaning, generic: entry.code === null && len === 1 };
    }
    return best;
  }

  /** The longest measure from `i` (the last of equals, as Rust's `max_by_key`). */
  private measureAt(i: number) {
    let best: MeasureEntry | null = null;
    for (const m of LEXICON.measures)
      if (this.wordsAt(i, m.words, true) && (!best || m.words.length >= best.words.length)) best = m;
    return best && { measure: best.measure, len: best.words.length, postfixOnly: best.postfixOnly };
  }

  private phraseAt(from: number, k: number, phrases: Phrase[]) {
    if (!this.same(from, k)) return null;
    let best: Phrase | null = null;
    for (const p of phrases)
      if (this.wordsAt(k, p.words, false) && (!best || p.words.length >= best.words.length)) best = p;
    return best && { cmp: best.cmp, len: best.words.length };
  }

  private numberAt(from: number, start: number) {
    let k = start;
    let money = false;
    if (this.at(from, k)?.kind === "euro") {
      money = true;
      k++;
    }
    const num = this.at(from, k);
    if (num?.kind !== "num") return null;
    k++;
    const after = this.at(from, k);
    if (after?.kind === "euro" || (after?.kind === "word" && ["eur", "euro", "euros"].includes(after.word))) {
      money = true;
      k++;
    }
    return { value: num.value, money, next: k };
  }

  private boundAt(i: number): { bound: Bound; money: boolean; next: number } | null {
    const t = this.toks[i]?.tok;
    if (!t) return null;
    if (t.kind === "op") {
      const n = this.numberAt(i, i + 1);
      return n && { bound: { kind: "compare", cmp: t.cmp, value: n.value }, money: n.money, next: n.next };
    }
    const before = this.phraseAt(i, i, LEXICON.comparatives);
    if (before) {
      const n = this.numberAt(i, i + before.len);
      return (
        n && { bound: { kind: "compare", cmp: before.cmp, value: n.value }, money: n.money, next: n.next }
      );
    }
    for (const [opening, joining] of [
      [
        ["entre", "between"],
        ["et", "and"],
      ],
      [
        ["de", "from"],
        ["a", "to"],
      ],
    ] as const) {
      if (!this.wordIn(i, i, [...opening])) continue;
      const a = this.numberAt(i, i + 1);
      if (!a || !this.wordIn(i, a.next, [...joining])) return null;
      const b = this.numberAt(i, a.next + 1);
      return (
        b && { bound: { kind: "range", a: a.value, b: b.value }, money: a.money || b.money, next: b.next }
      );
    }
    const a = this.numberAt(i, i);
    if (!a) return null;
    const k = a.next;
    if (this.at(i, k)?.kind === "dash" || this.wordIn(i, k, ["a", "to"])) {
      const b = this.numberAt(i, k + 1);
      if (b)
        return { bound: { kind: "range", a: a.value, b: b.value }, money: a.money || b.money, next: b.next };
    }
    if (this.at(i, k)?.kind === "plus")
      return { bound: { kind: "compare", cmp: "ge", value: a.value }, money: a.money, next: k + 1 };
    const after = this.phraseAt(i, k, LEXICON.suffixes);
    if (after)
      return {
        bound: { kind: "compare", cmp: after.cmp, value: a.value },
        money: a.money,
        next: k + after.len,
      };
    return { bound: { kind: "exact", value: a.value }, money: a.money, next: k };
  }

  private comparisonAt(i: number): { end: number; filter: ReadFilter } | null {
    const m = this.measureAt(i);
    const before = m && !m.postfixOnly ? m.measure : null;
    let j = before ? i + (m?.len ?? 0) : i;
    if (before && this.at(i, j)?.kind === "dash") j++;
    if (!this.same(i, j)) return null;
    const b = this.boundAt(j);
    if (!b) return null;
    let k = b.next;
    let measure: Measure;
    if (before) measure = before;
    else {
      const after = this.same(i, k) ? this.measureAt(k) : null;
      if (after) {
        k += after.len;
        measure = after.measure;
      } else if (b.money) measure = "price";
      else return null;
    }
    const money = measure === "price" || measure === "market";
    if (b.money && !money) return null;
    const bounds = toBounds(b.bound, money);
    return bounds && { end: k, filter: measured(measure, bounds) };
  }

  private gluedAt(i: number): { end: number; filter: ReadFilter } | null {
    if (this.toks[i]?.tok.kind === "times") {
      const n = this.numberAt(i, i + 1);
      if (!n || n.money) return null;
      const bounds = toBounds({ kind: "exact", value: n.value }, false);
      return bounds && { end: n.next, filter: measured("copies", bounds) };
    }
    const word = this.word(i);
    const glued = word && /^([^\d]*)(\d+)([^\d]*)$/u.exec(word);
    if (!glued) return null;
    const [, letters = "", digits = "", rest = ""] = glued;
    let measure: Measure | null;
    if (letters === "") measure = rest === "x" ? "copies" : null;
    else if (rest !== "") measure = null;
    else if (letters === "x") measure = "copies";
    else measure = measureWord(letters);
    if (!measure || digits.length > 6) return null;
    const bounds = toBounds({ kind: "exact", value: Number(digits) * 100 }, false);
    return bounds && { end: i + 1, filter: measured(measure, bounds) };
  }

  private cueValue(i: number, j: number, cue: Cue): Matched | null {
    if (!this.same(i, j)) return null;
    if (cue === "set") {
      const raw = this.raw(j);
      const code = raw.toUpperCase();
      const plausible =
        this.word(j) !== null && raw.length >= 2 && raw.length <= 8 && /^[A-Za-z0-9]+$/.test(raw);
      return plausible && this.isSet(code)
        ? {
            kind: "part",
            end: j + 1,
            meaning: null,
            filter: { kind: "set", value: [code] },
            only: true,
            generic: false,
          }
        : null;
    }
    const value = this.lexiconAt(j, true, (m) => accepts(cue, m));
    return (
      value && {
        kind: "part",
        end: j + value.len,
        meaning: value.meaning,
        filter: null,
        only: true,
        generic: false,
      }
    );
  }

  private matchAt(i: number): Matched | null {
    const measuredPart = this.comparisonAt(i) ?? this.gluedAt(i);
    if (measuredPart)
      return {
        kind: "part",
        end: measuredPart.end,
        meaning: null,
        filter: measuredPart.filter,
        only: true,
        generic: false,
      };
    const entry = this.lexiconAt(i, false, () => true);
    if (entry) {
      const end = i + entry.len;
      const m = entry.meaning;
      if (m.kind === "filler") return { kind: "filler", end };
      if (m.kind === "negation") return { kind: "negation", end };
      if (m.kind === "cue") return this.cueValue(i, end, m.value) ?? { kind: "filler", end };
      return { kind: "part", end, meaning: m, filter: null, only: false, generic: entry.generic };
    }
    const raw = this.raw(i);
    return this.word(i) !== null && codeLike(raw) && this.isSet(raw)
      ? {
          kind: "part",
          end: i + 1,
          meaning: null,
          filter: { kind: "set", value: [raw] },
          only: this.space === "DATABASE",
          generic: false,
        }
      : null;
  }

  private mark(first: number, last: number, use: Use) {
    for (let k = first; k < last; k++) this.uses[k] = use;
  }

  private push(first: number, m: Extract<Matched, { kind: "part" }>) {
    const index = this.found.length;
    this.found.push({
      first,
      last: m.end,
      span: this.span(first, m.end),
      meaning: m.meaning,
      filter: m.filter,
      only: m.only,
      generic: m.generic,
      allMonsters: false,
      group: null,
      state: "applied",
    });
    this.mark(first, m.end, { kind: "part", index });
    return m.end;
  }

  scan() {
    let i = 0;
    while (i < this.toks.length) {
      const m = this.matchAt(i);
      if (!m) i++;
      else if (m.kind === "filler") {
        this.mark(i, m.end, FILLER);
        i = m.end;
      } else if (m.kind === "negation") {
        const target = this.same(i, m.end) ? this.matchAt(m.end) : null;
        if (target?.kind === "part" && target.meaning?.kind === "ownership") {
          const owned = target.meaning.value;
          const flipped = owned === "owned" ? "missing" : owned === "missing" ? "owned" : "any";
          i = this.push(i, {
            ...target,
            meaning: { kind: "ownership", value: flipped },
            only: false,
            generic: false,
          });
        } else if (target?.kind === "part") {
          this.mark(i, target.end, FILLER);
          this.unread.push(this.span(i, target.end));
          i = target.end;
        } else i = m.end;
      } else i = this.push(i, m);
    }
    // Signs left over: a comparison without a measure is said; the rest says nothing.
    i = 0;
    while (i < this.toks.length) {
      const tok = this.toks[i]?.tok;
      if (this.uses[i]?.kind !== "name" || !tok) {
        i++;
        continue;
      }
      if (tok.kind === "op") {
        const end =
          this.same(i, i + 1) && this.uses[i + 1]?.kind === "name" && this.toks[i + 1]?.tok.kind === "num"
            ? i + 2
            : i + 1;
        this.mark(i, end, FILLER);
        this.unread.push(this.span(i, end));
        i = end;
      } else {
        if (tok.kind !== "word" && tok.kind !== "num") this.uses[i] = FILLER;
        i++;
      }
    }
  }

  // ── settling ───────────────────────────────────────────────────────────────────────────────

  settle() {
    this.joinLanguageConnectors();
    this.resolveMeanings();
    this.readOrGroups();
    this.dropGenericMonsters();
    this.applySpace();
  }

  private joinLanguageConnectors() {
    this.found.forEach((found, index) => {
      const first = found.first;
      if (
        found.meaning?.kind === "language" &&
        first > 0 &&
        this.same(first - 1, first) &&
        this.uses[first - 1]?.kind === "filler" &&
        this.wordIn(first - 1, first - 1, ["en", "in"])
      ) {
        found.first--;
        found.generic = false;
        found.span[0] = this.toks[first - 1]?.start ?? found.span[0];
        this.uses[first - 1] = { kind: "part", index };
      }
    });
  }

  private resolveMeanings() {
    const spellOrTrap = this.found.some(
      ({ meaning: m }) =>
        (m?.kind === "frame" && (m.value === "SPELL" || m.value === "TRAP")) ||
        (m?.kind === "cardType" && SPELL_PROPERTIES.includes(m.value)),
    );
    for (const found of this.found) {
      const m = found.meaning;
      if (!m) continue;
      found.meaning = null;
      found.allMonsters = m.kind === "monsterFrames";
      found.filter = toFilter(m, spellOrTrap);
    }
  }

  private readOrGroups() {
    for (const group of orGroups(this.segs)) {
      const parts = this.found
        .map((_, p) => p)
        .filter((p) => {
          const f = this.found[p];
          if (!f || f.state !== "applied") return false;
          for (let t = f.first; t < f.last; t++) if (group.includes(this.toks[t]?.seg ?? -1)) return true;
          return false;
        });
      if (parts.length === 0) continue;
      const wholeTerms =
        parts.length === group.length &&
        group.every((seg, k) => {
          const p = parts[k] ?? -1;
          const [first, last] = this.segTokens[seg] ?? [0, 0];
          const f = this.found[p];
          if (this.segs[seg]?.kind !== "run" || first >= last || !f) return false;
          for (let t = first; t < last; t++)
            if (!sameUse(this.uses[t], { kind: "part", index: p })) return false;
          return f.first === first && f.last === last;
        });
      let merged: ReadFilter | null = wholeTerms ? clone(this.found[parts[0] ?? -1]?.filter ?? null) : null;
      for (const p of parts.slice(1)) {
        const other = this.found[p]?.filter;
        if (!merged || !other || !union(merged, other)) {
          merged = null;
          break;
        }
      }
      if (merged) {
        const firstSeg = group[0] ?? 0;
        const lastSeg = group[group.length - 1] ?? 0;
        const first = this.found[parts[0] ?? -1]?.first ?? 0;
        const last = this.found[parts[parts.length - 1] ?? -1]?.last ?? 0;
        const only = parts.every((p) => this.found[p]?.only);
        for (const p of parts) (this.found[p] as Found).state = "gone";
        const index = this.found.length;
        this.found.push({
          first,
          last,
          span: [this.segs[firstSeg]?.start ?? 0, this.segs[lastSeg]?.end ?? 0],
          meaning: null,
          filter: merged,
          only,
          generic: false,
          allMonsters: false,
          group: [firstSeg, lastSeg],
          state: "applied",
        });
        this.mark(first, last, { kind: "part", index });
      } else {
        for (const p of parts) {
          const f = this.found[p] as Found;
          f.state = "gone";
          this.mark(f.first, f.last, NAME);
        }
      }
    }
  }

  private dropGenericMonsters() {
    const precise = this.found.some(
      (f) =>
        f.state === "applied" &&
        !f.allMonsters &&
        f.filter?.kind === "frame" &&
        f.filter.value.some((frame) => MONSTER_FRAMES.includes(frame)),
    );
    if (!precise) return;
    for (const f of this.found)
      if (f.state === "applied" && f.allMonsters) {
        f.state = "gone";
        this.mark(f.first, f.last, FILLER);
      }
  }

  private applySpace() {
    const order = this.found.filter((f) => f.state === "applied").sort((a, b) => a.span[0] - b.span[0]);
    let sets = 0;
    for (const found of order) {
      const filter = found.filter as ReadFilter;
      if (this.space === "COLLECTION" && filter.kind === "ownership") found.state = "elsewhere";
      else if (
        this.space === "DATABASE" &&
        (filter.kind === "language" || filter.kind === "condition" || filter.kind === "edition")
      ) {
        if (found.generic) {
          found.state = "gone";
          this.mark(found.first, found.last, NAME);
        } else found.state = "elsewhere";
      } else if (this.space === "DATABASE" && filter.kind === "set") {
        sets++;
        if (sets > 1) {
          found.state = "gone";
          this.mark(found.first, found.last, FILLER);
          this.unread.push(found.span);
        } else found.only = true;
      } else if (this.space === "DATABASE" && filter.kind === "market")
        found.filter = { kind: "price", value: filter.value };
    }
  }

  // ── output ─────────────────────────────────────────────────────────────────────────────────

  output(): SearchReading {
    const kept = this.found.filter((f) => f.state !== "gone").sort((a, b) => a.span[0] - b.span[0]);
    const parts = kept.filter((f) => f.state === "applied").map((f) => this.part(f));
    const elsewhere = kept.filter((f) => f.state === "elsewhere").map((f) => this.part(f));
    const unread = [...this.unread]
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .map(([s, e]) => this.text.slice(s, e).trim());
    return {
      parts,
      elsewhere,
      unread,
      name: this.name(),
      together: !this.leftover() && parts.some((p) => !p.onlyFilter),
    };
  }

  private part(found: Found): ReadPart {
    const [start, end] = found.span;
    const after = attachedEnd(this.text, end);
    const before = this.text.slice(0, start);
    const rest = this.text.slice(after);
    let asName: string | null = null;
    if (!found.only && !found.group) {
      const quoted = collapse(`${before}"${this.text.slice(start, end)}" ${rest}`);
      if (!(this.space === "DATABASE" && oneQuotedBlock(quoted))) asName = quoted;
    }
    return {
      text: this.text.slice(start, end).trim(),
      filter: found.filter as ReadFilter,
      onlyFilter: found.only,
      asName,
      without: collapse(`${before} ${rest}`),
    };
  }

  private leftover() {
    const tokenLeft = this.toks.some((t, i) => {
      if (this.uses[i]?.kind !== "name") return false;
      if (t.tok.kind === "word") return chars(t.tok.word) >= 2;
      if (t.tok.kind === "num") return chars(this.raw(i)) >= 2;
      return false;
    });
    return (
      tokenLeft ||
      this.segs.some(
        (s) =>
          s.kind === "protected" &&
          this.text
            .slice(s.start, s.end)
            .split(/[^\p{L}\p{N}]/u)
            .some((w) => chars(w) >= 2),
      )
    );
  }

  private name(): string | null {
    const grouped = this.found
      .filter((f) => f.state !== "gone" && f.group)
      .map((f) => f.group as [number, number]);
    const out: string[] = [];
    let hasTerm = false;
    this.segs.forEach((seg, index) => {
      if (grouped.some(([a, b]) => index >= a && index <= b)) return;
      if (seg.kind === "or") out.push(this.text.slice(seg.start, seg.end));
      else if (seg.kind === "protected" || seg.kind === "negated") {
        out.push(this.text.slice(seg.start, seg.end));
        hasTerm = true;
      } else {
        const [first, last] = this.segTokens[index] ?? [0, 0];
        let untouched = first < last;
        for (let t = first; t < last; t++) if (this.uses[t]?.kind !== "name") untouched = false;
        if (untouched) {
          out.push(this.text.slice(seg.start, seg.end));
          hasTerm = true;
          return;
        }
        for (let t = first; t < last; t++) {
          const kind = this.toks[t]?.tok.kind;
          if (this.uses[t]?.kind === "name" && (kind === "word" || kind === "num")) {
            out.push(this.raw(t));
            hasTerm = true;
          }
        }
      }
    });
    return hasTerm ? collapse(out.join(" ")) : null;
  }
}

/** The search syntax's terms (`api/fake/searchSyntax.ts`), with their ranges. */
function segments(text: string): Seg[] {
  const list: [number, string][] = [];
  for (let k = 0; k < text.length;) {
    const c = String.fromCodePoint(text.codePointAt(k) ?? 0);
    list.push([k, c]);
    k += c.length;
  }
  const offset = (k: number) => list[k]?.[0] ?? text.length;
  const ch = (k: number) => list[k]?.[1] ?? "";
  const segs: Seg[] = [];
  let i = 0;
  while (i < list.length) {
    const start = offset(i);
    const c = ch(i);
    if (isSpace(c)) {
      i++;
      continue;
    }
    if (c === "|") {
      segs.push({ kind: "or", start, end: offset(i + 1) });
      i++;
      continue;
    }
    const negated = c === "-" && i + 1 < list.length && !isSpace(ch(i + 1));
    let j = negated ? i + 1 : i;
    if (ch(j) === '"') {
      let close = j + 1;
      while (close < list.length && ch(close) !== '"') close++;
      if (close < list.length) {
        segs.push({ kind: negated ? "negated" : "protected", start, end: offset(close + 1) });
        i = close + 1;
      } else i = j + 1; // An unclosed quote is no phrase: the rest reads as plain words.
      continue;
    }
    while (j < list.length && !isSpace(ch(j)) && ch(j) !== '"' && ch(j) !== "|") j++;
    const end = offset(j);
    const kind: SegKind = negated ? "negated" : text.slice(start, end) === "OR" ? "or" : "run";
    segs.push({ kind, start, end });
    i = j;
  }
  return segs;
}

function runTokens(text: string, start: number, end: number): [Tok, number, number][] {
  const list: [number, string][] = [];
  for (let k = start; k < end;) {
    const c = String.fromCodePoint(text.codePointAt(k) ?? 0);
    list.push([k, c]);
    k += c.length;
  }
  const offset = (k: number) => list[k]?.[0] ?? end;
  const ch = (k: number) => list[k]?.[1];
  const out: [Tok, number, number][] = [];
  let i = 0;
  while (i < list.length) {
    const at = offset(i);
    const c = ch(i) ?? "";
    if (isAlnum(c)) {
      let j = i;
      while (j < list.length && isAlnum(ch(j) ?? "")) j++;
      const word = text.slice(at, offset(j));
      if (word.length <= 9 && /^[0-9]+$/.test(word)) {
        let value = Number(word) * 100;
        // A decimal comma or point with one or two digits: `5,50`, `0.5`.
        if ((ch(j) === "," || ch(j) === ".") && isDigit(ch(j + 1))) {
          let k = j + 1;
          while (isDigit(ch(k))) k++;
          const decimals = text.slice(offset(j + 1), offset(k));
          if (decimals.length <= 2 && !isAlnum(ch(k) ?? "")) {
            value += decimals.length === 1 ? Number(decimals) * 10 : Number(decimals);
            j = k;
          }
        }
        out.push([{ kind: "num", value }, at, offset(j)]);
      } else out.push([{ kind: "word", word: fold(word) }, at, offset(j)]);
      i = j;
      continue;
    }
    const next = ch(i + 1);
    let tok: Tok | null = null;
    let len = 1;
    if ((c === ">" && next === "=") || (c === "=" && next === ">"))
      [tok, len] = [{ kind: "op", cmp: "ge" }, 2];
    else if ((c === "<" && next === "=") || (c === "=" && next === "<"))
      [tok, len] = [{ kind: "op", cmp: "le" }, 2];
    else if (c === ">") tok = { kind: "op", cmp: "gt" };
    else if (c === "<") tok = { kind: "op", cmp: "lt" };
    else if (c === "=") tok = { kind: "op", cmp: "eq" };
    else if (c === "≥") tok = { kind: "op", cmp: "ge" };
    else if (c === "≤") tok = { kind: "op", cmp: "le" };
    else if (c === "€") tok = { kind: "euro" };
    else if (c === "+") tok = { kind: "plus" };
    // Only before a number (`2000-2500`, `link-2`): elsewhere a hyphen joins words.
    else if (c === "-" && isDigit(next)) tok = { kind: "dash" };
    else if (c === "×") tok = { kind: "times" };
    if (tok) out.push([tok, at, offset(i + len)]);
    i += tok ? len : 1;
  }
  return out;
}

function orGroups(segs: Seg[]): number[][] {
  const groups: number[][] = [];
  let current: number[] = [];
  let join = false;
  segs.forEach((seg, index) => {
    if (seg.kind === "or") join = current.length > 0;
    else if (seg.kind === "negated") {
      if (current.length > 1) groups.push(current);
      current = [];
      join = false;
    } else {
      if (!join) {
        if (current.length > 1) groups.push(current);
        current = [];
      }
      current.push(index);
      join = false;
    }
  });
  if (current.length > 1) groups.push(current);
  return groups;
}

function accepts(cue: Cue, m: Meaning): boolean {
  switch (cue) {
    case "frame":
      return ["frame", "monsterFrames", "normal", "ritual", "pendulum"].includes(m.kind);
    case "type":
      return ["cardType", "normal", "ritual"].includes(m.kind);
    case "set":
      return false;
    default:
      return m.kind === cue;
  }
}

function toFilter(m: Meaning, spellOrTrap: boolean): ReadFilter {
  switch (m.kind) {
    case "frame":
      return { kind: "frame", value: [m.value] };
    case "monsterFrames":
      return { kind: "frame", value: [...MONSTER_FRAMES] };
    case "normal":
      return spellOrTrap ? { kind: "cardType", value: ["NORMAL"] } : { kind: "frame", value: ["NORMAL"] };
    case "ritual":
      return spellOrTrap ? { kind: "cardType", value: ["RITUAL"] } : { kind: "frame", value: ["RITUAL"] };
    case "pendulum":
      return { kind: "pendulum" };
    case "limit":
      return { kind: "limit", value: [m.value] };
    case "copies":
      return { kind: "quantity", value: { min: m.value, max: null } };
    case "ownership":
      return { kind: "ownership", value: m.value };
    case "edition":
      return { kind: "edition", value: m.value } as ReadFilter;
    case "attribute":
    case "cardType":
    case "subtype":
    case "language":
    case "condition":
    case "rarity":
      return { kind: m.kind, value: [m.value] } as ReadFilter;
    default:
      throw new Error(`${m.kind} is not a part`);
  }
}

function union(into: ReadFilter, other: ReadFilter): boolean {
  if (into.kind !== other.kind || !("value" in into) || !("value" in other)) return false;
  if (!Array.isArray(into.value) || !Array.isArray(other.value)) return false;
  const values = into.value as unknown[];
  for (const v of other.value as unknown[]) if (!values.includes(v)) values.push(v);
  return true;
}

const clone = (filter: ReadFilter | null): ReadFilter | null =>
  filter && (JSON.parse(JSON.stringify(filter)) as ReadFilter);

function measured(measure: Measure, value: Bounds): ReadFilter {
  return measure === "copies" ? { kind: "quantity", value } : { kind: measure, value };
}

/** Inclusive bounds in the measure's unit (cents for money); a strict comparison moves by one unit. */
function toBounds(bound: Bound, money: boolean): Bounds | null {
  const MAX = 2 ** 31 - 1;
  const value = (hundredths: number): number | null => {
    if (money) return hundredths <= MAX ? hundredths : null;
    return hundredths % 100 === 0 && hundredths / 100 <= MAX ? hundredths / 100 : null;
  };
  if (bound.kind === "range") {
    const [a, b] = [value(bound.a), value(bound.b)];
    return a === null || b === null ? null : { min: Math.min(a, b), max: Math.max(a, b) };
  }
  const v = value(bound.value);
  if (v === null) return null;
  const cmp = bound.kind === "exact" ? "eq" : bound.cmp;
  switch (cmp) {
    case "eq":
      return { min: v, max: v };
    case "gt":
      return { min: Math.min(v + 1, MAX), max: null };
    case "ge":
      return { min: v, max: null };
    case "lt":
      return { min: null, max: v - 1 };
    case "le":
      return { min: null, max: v };
  }
}

function measureWord(word: string): Measure | null {
  const m = LEXICON.measures.find(
    (e) =>
      !e.postfixOnly &&
      e.words.length === 1 &&
      e.words[0] === word &&
      e.measure !== "price" &&
      e.measure !== "market",
  );
  return m?.measure ?? null;
}

const pluralOf = (word: string, of: string) =>
  chars(of) >= 3 &&
  word.length === of.length + 1 &&
  word.startsWith(of) &&
  (word.endsWith("s") || word.endsWith("x"));

const codeLike = (raw: string) =>
  raw.length >= 2 && raw.length <= 8 && /^[A-Z0-9]+$/.test(raw) && /[A-Z]/.test(raw);

/** Where a part ends once the signs stuck to it are taken too. */
function attachedEnd(text: string, end: number): number {
  for (let k = end; k < text.length; k++) {
    const c = text[k] ?? "";
    if (isAlnum(c) || isSpace(c) || c === '"' || c === "|") return k;
  }
  return text.length;
}

const collapse = (text: string) => text.split(/\s+/u).filter(Boolean).join(" ");

const oneQuotedBlock = (text: string) => {
  const t = text.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') && !t.slice(1, -1).includes('"');
};

/** Lexicon words, for tests that check every word of a name survives. */
export const FILLER_WORDS: ReadonlySet<string> = new Set(
  LEXICON.entries
    .filter((e) => (e.meaning.kind === "filler" || e.meaning.kind === "cue") && e.words.length === 1)
    .map((e) => e.words[0] ?? ""),
);
