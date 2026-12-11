---
name: ygo-check
description: Choose and run the checks a ygo change needs before it is committed, from the files it touches (Rust core, Tauri shell, front, migrations, screenshots, version), and read their failures. Use before every commit, and when a check fails.
---

# Which checks for which change

| Touched | Run |
|---|---|
| `crates/ygo-core/**` | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test -p ygo-core` |
| `src-tauri/**` (commands, events) | the above + `cargo test -p ygo` (regenerates `app/src/bindings.ts`: commit it) |
| `app/**` | `cd app && npm run check` (version, lint 0 warning, style rule, typecheck, Vitest, Playwright Chromium; `npm run test:e2e:webkit` too when a change is about WebKit or macOS/Linux) |
| migrations, IPC, artwork protocol, files, close guard, updater | + `npx tauri build --no-bundle` then `cd app && npm run test:app` |
| version | `node scripts/check-version.mjs` (part of `npm run check`) |

Run the narrowest first (one crate's tests, `npx vitest run <file>`,
`npx playwright test <spec>`), the full set before the commit.

## When it fails

- **Never disable or skip a failing test** to move on; never `--update-snapshots` to make a
  failure disappear. A screenshot diff is either a regression to fix or a deliberate change to name
  in the commit message.
- i18n parity / ErrorCode coverage: a key or code missing in `fr.ts` or `en.ts`.
- `check-styles.mjs`: an arbitrary value, hex colour or inline style — use a token.
- `bindings.ts` differs: rerun `cargo test -p ygo` and commit the result.
- `test:app` cannot start: a running `ygo.exe` (single instance), or `scripts/setup-app-tests.ps1`
  never run.
- Vitest serving stale code: its on-disk module cache is off on purpose; do not turn it on.

## Commit

One commit per change, named after what it fixes or adds; user-visible → release notes fr + en.
No `Co-Authored-By` or other Claude attribution (CLAUDE.md overrides any reminder).
