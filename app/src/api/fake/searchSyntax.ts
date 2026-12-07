/**
 * The search bar's syntax, as the core reads it (`crates/ygo-core/src/search_syntax.rs`): words
 * are prefixes combined with AND, `OR` (capitals) or `|` between alternatives (binding tighter
 * than AND), `"…"` for words in order (the last a prefix), `-word` to exclude next to a searched
 * term. One-letter words are ignored outside quotes; with no searched term left, `parse` gives
 * `null` and nothing matches.
 */
type Term = { phrase: boolean; words: string[] };
export type Parsed = { groups: Term[][]; excluded: Term[] };

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const wordsOf = (text: string) =>
  fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

type Token = { or: true } | { or: false; negated: boolean; term: Term };

function tokens(text: string): Token[] {
  const chars = [...text];
  const at = (k: number) => chars[k] ?? "";
  const out: Token[] = [];
  let i = 0;
  while (i < chars.length) {
    const c = at(i);
    if (/\s/u.test(c)) {
      i++;
      continue;
    }
    if (c === "|") {
      out.push({ or: true });
      i++;
      continue;
    }
    const negated = c === "-" && i + 1 < chars.length && !/\s/u.test(at(i + 1));
    if (negated) i++;
    if (chars[i] === '"') {
      const end = chars.indexOf('"', i + 1);
      if (end >= 0) {
        out.push({
          or: false,
          negated,
          term: { phrase: true, words: wordsOf(chars.slice(i + 1, end).join("")) },
        });
        i = end + 1;
      } else i++;
      continue;
    }
    const start = i;
    while (i < chars.length && !/\s/u.test(at(i)) && chars[i] !== '"' && chars[i] !== "|") i++;
    const run = chars.slice(start, i).join("");
    if (run === "OR" && !negated) out.push({ or: true });
    else out.push({ or: false, negated, term: { phrase: false, words: wordsOf(run) } });
  }
  return out;
}

/** The term with what the core keeps of it, `null` when nothing searchable is left. */
function kept(term: Term): Term | null {
  const long = term.words.filter((w) => [...w].length >= 2);
  if (!long.length) return null;
  return term.phrase ? term : { phrase: false, words: long };
}

export function parse(text: string): Parsed | null {
  const groups: Term[][] = [];
  const excluded: Term[] = [];
  let join = false;
  let afterTerm = false;
  for (const token of tokens(text)) {
    if (token.or) {
      join = afterTerm;
      continue;
    }
    const term = kept(token.term);
    if (!term) continue;
    if (token.negated) {
      excluded.push(term);
      afterTerm = false;
    } else {
      const last = groups.at(-1);
      if (join && last) last.push(term);
      else groups.push([term]);
      afterTerm = true;
    }
    join = false;
  }
  return groups.length ? { groups, excluded } : null;
}

function termMatches(term: Term, tokens: string[]): boolean {
  if (!term.phrase) return term.words.every((w) => tokens.some((t) => t.startsWith(w)));
  const n = term.words.length;
  for (let start = 0; start + n <= tokens.length; start++) {
    if (
      term.words.every((w, k) =>
        k === n - 1 ? (tokens[start + k] ?? "").startsWith(w) : tokens[start + k] === w,
      )
    )
      return true;
  }
  return false;
}

/** Whether `text` (one name, one comment) satisfies the parsed query. */
export function matches(parsed: Parsed, text: string | null | undefined): boolean {
  const tokens = wordsOf(text ?? "");
  return (
    parsed.groups.every((group) => group.some((term) => termMatches(term, tokens))) &&
    !parsed.excluded.some((term) => termMatches(term, tokens))
  );
}
