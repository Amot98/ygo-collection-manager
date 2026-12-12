# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

`ygo` is a Yu-Gi-Oh! collection manager distributed as a **native desktop application**: one
installer, one window, one folder of data. No browser, no local HTTP server, no account.

The parts, two of them with their own `CLAUDE.md`:

- [`crates/ygo-core/`](crates/ygo-core/CLAUDE.md) — everything the application knows (collection,
  Database, prices, journal, imports, SQLite), in Rust, **with no dependency on a window**.
- [`app/`](app/CLAUDE.md) — the React interface shown in the window.
- `src-tauri/` — the Tauri 2 shell: one command per core operation, the artwork protocol, the
  plugins (dialog, opener, updater, window state, single instance, log). Commands do no work of
  their own; a rule found here belongs in the core.
- `crates/ygo-cli/` — a development tool running one core operation from the command line and
  printing JSON (debugging, checking a migration on a copy of a database).

## Commands

```bash
npm ci && (cd app && npm ci)              # once: Tauri CLI at the root, the front in app/
npx tauri dev                             # the application, front hot-reloaded
cd app && npm run dev:web                 # the front alone in a browser, on the simulated core
cargo test --workspace                    # core tests (SQLite in a temp folder, no network)
cd app && npm run check                   # lint, style rule, typecheck, Vitest, Playwright
cd app && npm run test:app                # WebdriverIO on the built binary (scripts/setup-app-tests.ps1 once)
npx tauri build --no-bundle               # target/release/ygo.exe, what test:app drives
scripts/release.ps1 [-Publish]            # everything checked, signed installer, latest.json, GitHub release
```

**Tests exist and are expected**: core rules in `cargo test`, the front on a simulated core with Playwright screenshots
and accessibility checks, and smoke tests on the real binary. A failing test is never disabled to
move on. **Never point a run at the real `~/.ygo`: use `YGO_HOME`.**

**Commits and pull requests are authored by the owner alone**: no `Co-Authored-By` trailer, no
"Generated with Claude Code" line, no other attribution to Claude or Anthropic, whatever a default
or a reminder suggests. One commit per change, named after what it fixes or adds.

**One version** (`major.minor.patch`, major ≥ 1, as Windows Installer requires): the workspace
`Cargo.toml`, copied into `app/package.json`; `tauri.conf.json` has none. Change it with
`node scripts/set-version.mjs X.Y.Z`; `scripts/check-version.mjs` (run by `npm run check`) refuses a
mismatch.

## Releases and updates

There is no CI, by choice (no GitHub Actions minutes): `scripts/release.ps1` runs every check,
builds the per-user NSIS installer (no administrator, `%LOCALAPPDATA%`, Start menu and desktop
shortcuts), signs the updater artifacts, writes `latest.json`, and with `-Publish` creates the
GitHub release and deletes the older ones (their tags are kept: only the latest release is needed
for updates). Installed copies read `latest.json` from the URL in `src-tauri/tauri.conf.json`
(`plugins.updater.endpoints`) and install a new version only when the user clicks **Mettre à jour**.

- **Every release has its notes, in French and English**: `app/release-notes/fr/X.Y.Z.md` and
  `app/release-notes/en/X.Y.Z.md`, written for the user (what changed, not how). The app bundles
  them and shows them in **Paramètres › Nouveautés** in the interface's language (versions up to
  the installed one); `release.ps1` uses both for the GitHub release and `latest.json`;
  `check-version.mjs` refuses a version without both files. Supported Markdown:
  `###` headings, `-` lists, paragraphs, `**bold**`, `` `code` `` (`features/settings/releaseNotes.ts`).
  Write the next version's file as changes land; it stays hidden until that version is installed.
- **The updater private key is `~/.tauri/ygo-updater.key` and is never committed.** Its public half
  is in `tauri.conf.json`. Losing it means installed copies can no longer be updated: they accept
  only installers signed with it.
- **Releases must be readable anonymously** for updates and sharing to work: a release on a private
  repository is visible to its collaborators only. The script warns.
- `scripts/verify-update.mjs` proves the chain on this machine: installs a 1.0.0 pointed at a local
  manifest, updates it to a 1.0.1 from the banner, checks the version, the restart and the data, and
  uninstalls.
- Installers are unsigned: SmartScreen warns on first run (`docs/INSTALL.md` tells recipients what
  to click). Removing the warning needs a paid code-signing certificate.
- Each installer is built on the platform it targets. Windows is the only target so far; macOS and
  Linux have no installer yet.

## Everything the user owns lives in one directory

`~/.ygo` (`YGO_HOME` to point elsewhere): `ygo.sqlite` (the only source of truth), `images/`
(artwork cache, `{passcode}.jpg`), `sheets/` (Konami's deck sheets, downloaded the first time one
is filled), `logs/ygo-desktop.log`. Uninstalling leaves the
folder alone. Never write application data next to the executable: the installation directory is
replaced by every update.
Any other file or folder found there is left alone. The one folder read outside it is the scan
folder (`docs/ARCHITECTURE.md` D22): read, never written.

## Why it is shaped this way, and what not to add

One process, one file, one window. The reasons are worth knowing because they say what *not* to
introduce:

- **No server.** A desktop install serves one person: there is no HTTP endpoint, no
  authentication, no token. The window talks to the core over Tauri's IPC, which no web page can
  reach.
- **No separate index.** Search is SQLite FTS5: the index is a table in the same database, written
  in the same transaction as the rows, so there is no read model to rebuild and no "index
  incomplete" state.
- **A small runtime.** The installer is about 4 MB; the window is the system WebView.
- **Two enforced boundaries.** `ygo-core` knows nothing about the window, so its rules run in
  `cargo test`; and the front reaches the core only through `CoreApi`, so its screens run on a
  simulated core. Other lines between modules are read, not enforced.

If something here needs to scale, it is one feature and the answer is a better query, not another
process.

## Where to read next

- `docs/ARCHITECTURE.md` — decisions (D1–D20), schema, code layout, business rules.
- `docs/COMMANDS.md` — every command: inputs, outputs, errors, effects.
- `docs/DESIGN.md` — the interface: principles, tokens, components, screens, states.
- `docs/INSTALL.md` — installing, for the people the application is shared with.

## Known gaps

- **macOS and Linux**: no installer, not run on those systems yet.
- **The Database is downloaded** from YGOPRODeck and YAML Yugi, and prices from Cardmarket's public
  catalogue: a first launch needs a network connection and a few minutes.
- **Unsigned installers** (see above).
