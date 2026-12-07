/**
 * The deck files ygo reads and writes: `.ydk` (EDOPro, YGO Omega…), `ydke://` links, a plain text
 * list (« 3 Nom » or « Nom x3 », with Main / Extra / Side sections), and the shopping list of
 * missing cards as CSV.
 */
import { allocateOwnership, type CardMap, type DeckLists, type Zone } from "@/features/decks/rules";

/** `.ydk`: « #main », « #extra », « !side », one passcode per line; anything else is ignored. */
export function parseYdk(text: string): DeckLists {
  const deck: DeckLists = { main: [], extra: [], side: [] };
  let zone: Zone = "main";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "#main") zone = "main";
    else if (line === "#extra") zone = "extra";
    else if (line === "!side") zone = "side";
    else if (/^\d{1,10}$/.test(line)) deck[zone].push(Number(line));
  }
  return deck;
}

export function toYdk(deck: DeckLists, includeSide = true): string {
  return (
    [
      "#created by ygo",
      "#main",
      ...deck.main,
      "#extra",
      ...deck.extra,
      ...(includeSide ? ["!side", ...deck.side] : []),
    ].join("\n") + "\n"
  );
}

/** `ydke://`: three lists of passcodes as little-endian uint32, each in base64, each followed by « ! ». */
function base64FromIds(ids: number[]): string {
  const bytes = new Uint8Array(ids.length * 4);
  const view = new DataView(bytes.buffer);
  ids.forEach((id, i) => view.setUint32(i * 4, id, true));
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function idsFromBase64(text: string): number[] {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const out: number[] = [];
  for (let i = 0; i + 3 < bytes.length; i += 4) out.push(view.getUint32(i, true));
  return out;
}

export function toYdke(deck: DeckLists, includeSide = true): string {
  return `ydke://${base64FromIds(deck.main)}!${base64FromIds(deck.extra)}!${includeSide ? base64FromIds(deck.side) : ""}!`;
}

/** Throws `Error("invalidYdke")` when the text is not a ydke:// link. */
export function parseYdke(url: string): DeckLists {
  const m = url.trim().match(/^ydke:\/\/([^!]*)!([^!]*)!([^!]*)!?$/);
  if (!m) throw new Error("invalidYdke");
  try {
    return {
      main: idsFromBase64(m[1] ?? ""),
      extra: idsFromBase64(m[2] ?? ""),
      side: idsFromBase64(m[3] ?? ""),
    };
  } catch {
    throw new Error("invalidYdke");
  }
}

export type TextLine = { zone: Zone; qty: number; name: string };

/** A text list: « 3 Magicien Sombre », « 3x Magicien Sombre » or « Magicien Sombre x3 », with
 * optional « Main », « Extra », « Side » headings (« Main Deck: », « Extra (15) »…). */
export function parseTextList(text: string): TextLine[] {
  const out: TextLine[] = [];
  let zone: Zone = "main";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;
    const heading = line
      .toLowerCase()
      .replace(/\(\d+\)/, "")
      .replace(/[:\s]+$/, "")
      .replace(/\s*deck$/, "")
      .trim();
    if (heading === "main") {
      zone = "main";
      continue;
    }
    if (heading === "extra") {
      zone = "extra";
      continue;
    }
    if (heading === "side") {
      zone = "side";
      continue;
    }
    let m = line.match(/^(\d+)\s*[x×]?\s+(.+)$/i);
    if (m) {
      out.push({ zone, qty: Number(m[1]), name: (m[2] ?? "").trim() });
      continue;
    }
    m = line.match(/^(.+?)\s+[x×]\s*(\d+)$/i);
    if (m) {
      out.push({ zone, qty: Number(m[2]), name: (m[1] ?? "").trim() });
      continue;
    }
    out.push({ zone, qty: 1, name: line });
  }
  return out;
}

export function toTextList(
  deck: DeckLists,
  cards: CardMap,
  titles: Record<Zone, string>,
  includeSide = true,
): string {
  const block = (zone: Zone) => {
    const order: number[] = [];
    const n = new Map<number, number>();
    for (const p of deck[zone]) {
      if (!n.has(p)) order.push(p);
      n.set(p, (n.get(p) ?? 0) + 1);
    }
    return [
      `${titles[zone]} (${deck[zone].length})`,
      ...order.map((p) => `${n.get(p)} ${cards.get(p)?.card.name ?? p}`),
    ].join("\n");
  };
  return [block("main"), block("extra"), ...(includeSide ? [block("side")] : [])].join("\n\n") + "\n";
}

/** The missing cards as CSV (« ; », for Excel in French): name, passcode, quantity, unit price,
 * total, prices in euros. `header` names the columns in the interface's language. */
export function missingCsv(deck: DeckLists, cards: CardMap, header: string[]): string {
  const { missing } = allocateOwnership(deck, cards);
  const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const euros = (cents: number) => (cents / 100).toFixed(2);
  const rows = [...missing].map(([p, n]) => {
    const info = cards.get(p);
    const price = info?.priceCents ?? null;
    return [
      quote(info?.card.name ?? String(p)),
      p,
      n,
      price != null ? euros(price) : "",
      price != null ? euros(price * n) : "",
    ].join(";");
  });
  return [header.join(";"), ...rows].join("\n") + "\n";
}

/** The missing cards as lines to paste: « 2 Magicien Sombre ». */
export function missingList(deck: DeckLists, cards: CardMap): string {
  const { missing } = allocateOwnership(deck, cards);
  return [...missing].map(([p, n]) => `${n} ${cards.get(p)?.card.name ?? p}`).join("\n") + "\n";
}

/** A file name from a deck name: accents and symbols dropped, spaces as dashes. */
export function fileNameOf(name: string, extension: string): string {
  const base =
    name
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .toLowerCase() || "deck";
  return `${base}.${extension}`;
}
