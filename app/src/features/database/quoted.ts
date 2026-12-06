/**
 * The names a card text quotes — `"K9"`, `""Une Affaire pour K9""` — split out so each can be a
 * link to a Database search. A quoted name may itself contain quotes (a card named
 * `"A Case for K9"`, quoted again), hence runs of quotes on both sides; an unbalanced quote that
 * would swallow a sentence is left as text.
 */
export type TextPart = { text: string; term?: string };

const QUOTED = /["“”]+([^"“”\n]{1,80}?)["“”]+/g;

export function splitQuoted(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(QUOTED)) {
    const term = match[1]?.trim();
    if (!term) continue;
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: match[0], term });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
