# ygo

A desktop application for managing a Yu-Gi-Oh! card collection, on Windows: one installer, one
window, one folder of data. No account, no server, nothing leaves your computer except the
downloads of the card Database and of updates.

- Track the cards you own — printing, rarity, language, condition, edition, price, comment — with
  instant search, filters that apply as you click, multi-key sorting, saved filters, bulk edit and
  delete, and a full undo/redo history (Ctrl+Z).
- Browse the whole Database (cards, sets, translations, artwork, banlist) from YGOPRODeck and
  YAML Yugi, in six card languages, and see what you already own.
- Value the collection with Cardmarket's published price files: market trend per printing, price
  history, estimated value.
- Import and export the collection as CSV.
- French and English, two themes, dark and light. Updates itself when you agree to.

**Installing:** [docs/INSTALL.md](docs/INSTALL.md). Everything lives in `~/.ygo`; uninstalling leaves it
there.

## Building

| To | You need |
|---|---|
| Build and run | Rust (stable, `rustup`), Node 20+ and npm, the WebView2 runtime (part of Windows 10/11) |
| Run the desktop smoke tests | `scripts/setup-app-tests.ps1` once (tauri-driver, msedgedriver) |
| Publish a release | the updater signing key in `~/.tauri/ygo-updater.key`, and `gh auth login` |

```bash
npm ci && (cd app && npm ci)
npx tauri dev                       # the application, hot-reloaded front
cd app && npm run dev:web           # the interface alone in a browser, on a simulated core
```

Never point an experiment at your real data: `YGO_HOME=/some/folder` makes the application use
another folder.

## Checking

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace              # the core's rules
cd app && npm run check             # lint, typecheck, unit tests, screens on Chromium (WebKit: npm run test:e2e:webkit)
cd app && npm run test:app          # the built application (after npx tauri build --no-bundle)
```

## Releasing

```bash
node scripts/set-version.mjs 1.0.1   # the one version, everywhere
scripts/release.ps1                  # every check, signed installer, portable zip, latest.json, notes
scripts/release.ps1 -Publish         # ...and the GitHub release that installed copies update from
```

There is no CI by choice; releases are built on this machine. The installer is unsigned, so
Windows SmartScreen warns on first run.

## Where to read next

- `CLAUDE.md` — the parts, the data folder, releases, and why the application is shaped this way.
- `crates/ygo-core/CLAUDE.md`, `app/CLAUDE.md` — the core's and the interface's rules.
- `docs/ARCHITECTURE.md` — decisions, schema, code layout, business rules.
- `docs/COMMANDS.md` — every command between the interface and the core.
- `docs/DESIGN.md` — the interface: principles, tokens, components, screens, states.
- `docs/INSTALL.md` — installing, for the people you share it with.
