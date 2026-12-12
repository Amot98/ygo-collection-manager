/**
 * A stand-in for the Database's upstream (YGOPRODeck, YAML Yugi, artwork, Konami's deck sheet)
 * for the smoke tests:
 * the real application imports from it through `YGO_UPSTREAM_BASE`, laid out like
 * crates/ygo-core/src/Database/tests.rs. No test ever reaches the real services.
 */
import { createServer, type Server } from "node:http";

const DARK_MAGICIAN = {
  id: 46986414,
  name: "Dark Magician",
  desc: "The ultimate wizard.",
  frameType: "normal",
  typeline: ["Spellcaster", "Normal"],
  attribute: "DARK",
  atk: 2500,
  def: 2100,
  level: 7,
  archetype: "Dark Magician",
  card_sets: [{ set_code: "LOB-EN005", set_rarity: "Ultra Rare" }],
};
const BLUE_EYES = {
  id: 89631139,
  name: "Blue-Eyes White Dragon",
  desc: "Legendary.",
  frameType: "normal",
  typeline: ["Dragon", "Normal"],
  attribute: "LIGHT",
  atk: 3000,
  def: 2500,
  level: 8,
  archetype: "Blue-Eyes",
  card_sets: [{ set_code: "LOB-001", set_rarity: "Ultra Rare" }],
};

/** A real 1×1 image, so the window can decode what the artwork protocol serves. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * A stand-in for Konami's French deck sheet: one A4 page without form fields, bearing the labels
 * the core recognises the sheet by (crates/ygo-core/src/decks/sheet). Built with its cross-reference
 * table, as a real PDF.
 */
function frenchSheet(): Buffer {
  const content = "BT /F1 10 Tf 20 20 Td (Cartes Monstre COSSY ID Side Deck) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.2 841.68] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.7\n";
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

const ROUTES: Record<string, [number, string, string | Buffer]> = {
  "/sheets/YGO_Constructed_Decklist_FR.pdf": [200, "application/pdf", frenchSheet()],
  "/cardsets": [
    200,
    "application/json",
    JSON.stringify([
      {
        set_code: "LOB",
        set_name: "Legend of Blue Eyes White Dragon",
        tcg_date: "2002-03-08",
        num_of_cards: 126,
      },
    ]),
  ],
  "/cardinfo": [200, "application/json", JSON.stringify({ data: [DARK_MAGICIAN, BLUE_EYES] })],
  "/translations/all.json": [
    200,
    "application/json",
    JSON.stringify([{ password: 46986414, name: { fr: "Magicien Sombre" } }]),
  ],
  "/img/46986414.jpg": [200, "image/png", PIXEL],
  "/img/89631139.jpg": [200, "image/png", PIXEL],
};

export function startUpstream(): Promise<{ server: Server; base: string }> {
  // `POST /__slow?ms=…` delays the card list from then on (0 to stop): a spec that needs an
  // import still running a moment later sets it, and resets it. Specs run one at a time.
  let cardDelay = 0;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://upstream");
    if (url.pathname === "/__slow") {
      cardDelay = Number(url.searchParams.get("ms") ?? 0);
      response.writeHead(204).end();
      return;
    }
    const [status, type, body] = ROUTES[url.pathname] ?? [404, "text/plain", "not found"];
    const send = () => {
      response.writeHead(status, { "Content-Type": type, "Content-Length": Buffer.byteLength(body) });
      response.end(body);
    };
    if (url.pathname === "/cardinfo" && cardDelay > 0) setTimeout(send, cardDelay);
    else send();
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({ server, base: `http://127.0.0.1:${port}` });
    }),
  );
}
