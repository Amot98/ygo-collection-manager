# ygo-core

Everything the application knows, as a library: collection, Database, prices, undo journal,
imports, preferences, all over one SQLite file. **No dependency on Tauri or any window** — that
is the boundary that lets every rule here run in `cargo test`, and `ygo-cli` reuse them unchanged.
`src-tauri` is a thin layer of commands over [`Core`](src/lib.rs).

## Layout (by theme)

| Module | What it owns |
|---|---|
| `storage/` | `Db`: **one writer connection, a pool of readers** (`Db::write` runs a transaction, `Db::read` a reader), WAL, pragmas, the SQL function `fold`, migrations (`V1__schema.sql`, `V2__…`, `V4__rename_catalogue_to_database.sql`…) |
| `collection/` | rows (`cards.rs`: add with merge, update with optimistic version, bulk, delete), search (`search.rs`: FTS5 + filters + multi-key sort + pagination + totals), CSV both ways (`csv.rs`), saved filters |
| `history/` | the state-based journal: every change stores the rows before and after; undo, redo, rewind, revert; 100 changes kept |
| `database/` | the import pipeline `SETS → CARDS → TRANSLATIONS → IMAGES` (+ `BANLIST`, + `GENESYS` points) from `upstream.rs`, search in every card language, sets, archetypes |
| `decks/` | decks (saved outside the journal), their summaries, the game's deck rules (`rules.rs`, mirrored by the front's `features/decks/rules.ts`), and Konami's tournament deck sheet filled as a PDF (`sheet/`, D25: downloaded once into `sheets/`, form fields or measured boxes, `lopdf`) |
| `wants/` | the wishlist (D23): one row per target, merged on add; priced from the latest snapshot, « below » and « newly below » the maximum worked out on read |
| `prices/` | Cardmarket exports read in place (`files.rs`) or downloaded first (`download.rs`), the ported resolvers (`names.rs`, `resolvers.rs`), snapshots (12 kept), per-card and best prices (`query.rs`) |
| `recognize/` | « Ajouter depuis une photo » (D21): the photo read by Windows' OCR (`ocr.rs`, behind `PhotoReader` so tests use canned lines) in passes with raised local contrast (`contrast.rs`); card codes, names, passcodes read from the text (`reading.rs`) and weighed against the Database. Writes nothing |
| `search_reading/` | the search assistant (D26): a request in everyday words, French or English, read into filters by a lexicon (`lexicon.rs`) and rules R1–R5; never the search bar's text, which stays a name search (`search_syntax.rs`). `cases.json` is the table every implementation of the reading must pass |
| `scan.rs` | the scan folder (D22): a folder (the linked phone's camera, mirrored by Windows) listed every 5 s by a thread; its new photos are recognised once and wait in « Photos à valider » (`scan_photos`) until added or dismissed. Reads the folder, never writes to it |
| `imports/` | the job registry: one import per kind, stages with progress, cancellation, the sink that pushes each state to the window |
| `images.rs` | artwork on demand: served from `~/.ygo/images`, downloaded once when missing |
| `settings.rs`, `settings_file.rs`, `home.rs`, `error.rs`, `vocabulary.rs`, `text.rs` | preferences and their JSON export/import, the data folder (`YGO_HOME`), `AppError` + `ErrorCode`, the wire enums, `fold` |

## Rules that hold everywhere

- **The error contract is `ErrorCode`.** The front translates the code; `message` is English for
  the log. Adding a code breaks the front's exhaustive i18n test until it is worded — on purpose.
- **Money is integer cents; instants are UTC RFC 3339 with six fractional digits**
  (`crate::timestamp`), so they sort as text. CSV dates are days, read and written as **local**
  days (`csv.rs`).
- **One write path.** Every mutation goes through `Db::write` and records its journal entry in the
  same transaction; a change that alters nothing is not journaled. Reads never write.
- **Migrations are append-only.** Never edit a shipped `V*.sql`; add the next one. A database
  written by a newer version is refused with `DATABASE_TOO_NEW`.
- **`fold`** (lowercase, accents removed) is the one normalisation for sort columns and
  case/accent-insensitive equality, registered as an SQL function: write and read sides must use
  the same one.
- **The FTS index is a table in the same database**, keyed by a derived rowid
  (`passcode * 8 + language slot`), written in the same transaction as the rows: there is no read
  model to rebuild.
- **Imports run on their own thread** (blocking `reqwest`, streamed JSON, size caps) and report
  through the job registry; they are resumable — a stopped Database import keeps what it wrote.
- **Behaviour decided by the owner is written down.** Decisions (D1–D20) and deliberate choices
  (one-letter words ignored, absent values sorted last, Overframe rarities chosen by the user,
  never imported…) are in `docs/ARCHITECTURE.md`. Do not "fix" one silently: change the document with it.

## Tests

`cargo test -p ygo-core` — each module's `tests` (temporary database, no network: the upstream is
served from canned files). `cargo test -p ygo` regenerates the front's contract
`app/src/bindings.ts` from the commands' types; commit it with the change.

`ygo-cli` (`cargo run -p ygo-cli -- <command>`, `YGO_HOME` set) runs one core operation and prints
JSON — handy to check a migration on a copy of a real database before shipping it.
