/**
 * The release notes: one Markdown file per version in `app/release-notes/X.Y.Z.md`, bundled at
 * build time. The same file is the GitHub release's description (scripts/release.ps1), and
 * `scripts/check-version.mjs` refuses a version without one.
 *
 * Only a small subset of Markdown is read — `###` headings, `-` lists, paragraphs, `**bold**`
 * and `` `code` `` — which is all a note needs, without a Markdown dependency.
 */

const files = import.meta.glob<string>("../../../release-notes/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

export type Inline = { kind: "text" | "strong" | "code"; text: string };
export type Block =
  | { kind: "heading"; text: Inline[] }
  | { kind: "paragraph"; text: Inline[] }
  | { kind: "list"; items: Inline[][] };
export type ReleaseNote = { version: string; blocks: Block[] };

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/** Negative when `a` is older than `b`. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => (VERSION.exec(v) ?? []).slice(1).map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const delta = (x[i] ?? 0) - (y[i] ?? 0);
    if (delta) return delta;
  }
  return 0;
}

export function parseInline(text: string): Inline[] {
  const parts: Inline[] = [];
  const pattern = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push({ kind: "text", text: text.slice(last, match.index) });
    parts.push(
      match[1] != null ? { kind: "strong", text: match[1] } : { kind: "code", text: match[2] ?? "" },
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

export function parseNote(markdown: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: string[] | null = null;
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", text: parseInline(paragraph.join(" ")) });
    if (list) blocks.push({ kind: "list", items: list.map(parseInline) });
    paragraph = [];
    list = null;
  };
  for (const raw of markdown.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = /^[-*]\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (heading) {
      flush();
      blocks.push({ kind: "heading", text: parseInline(heading[1] ?? "") });
    } else if (item) {
      if (paragraph.length) flush();
      (list ??= []).push(item[1] ?? "");
    } else if (list && /^\s{2,}/.test(raw)) {
      // A continuation line of the last item.
      list[list.length - 1] += ` ${line}`;
    } else {
      if (list) flush();
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

/** Notes of `installed` and every older version, newest first. */
export function releaseNotes(installed: string, sources: Record<string, string> = files): ReleaseNote[] {
  return Object.entries(sources)
    .map(([path, markdown]) => ({ version: path.split("/").pop()?.replace(/\.md$/, "") ?? "", markdown }))
    .filter(({ version }) => VERSION.test(version) && compareVersions(version, installed) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version))
    .map(({ version, markdown }) => ({ version, blocks: parseNote(markdown) }));
}
