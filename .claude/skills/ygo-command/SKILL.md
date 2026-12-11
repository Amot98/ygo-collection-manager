---
name: ygo-command
description: Add or change an operation between the ygo interface and its Rust core, end to end. Use when a feature needs a new Tauri command, a new field on an existing command's input or output, a new ErrorCode, or a new core event: core function and test, src-tauri command, bindings.ts, CoreApi, simulated core, query hook, i18n, docs/COMMANDS.md.
---

# A command, from the core to the screen

Every operation crosses the same layers in the same order. Skipping one breaks a test later
(bindings out of date, fake core missing a method, untranslated ErrorCode) or, worse, nothing at
all: the simulated core silently disagrees with the real one.

## Order

1. **Core rule** in `crates/ygo-core/src/<module>/` — no Tauri type. Mutations go through
   `Db::write` and record their journal entry in the same transaction (decks are the exception,
   see ARCHITECTURE D19). Money in integer cents, instants via `crate::timestamp`.
   Write the test in the module's `tests` (temporary database, upstream from canned files).
2. **Errors**: reuse an `ErrorCode` (`error.rs`) when one fits. A new code must be worded in
   `app/src/i18n/fr.ts` and `en.ts` (`errors.<CODE>`): the exhaustive test fails until it is.
3. **Command** in `src-tauri/src/commands/<theme>.rs`: input validation → one core call. No rule
   here. Register it in `collect_commands![…]` in `src-tauri/src/lib.rs`.
4. **Contract**: `cargo test -p ygo` regenerates `app/src/bindings.ts`. Commit it with the change.
5. **Simulated core** `app/src/api/fake/<theme>.ts` (+ `index.ts`): same behaviour, same errors,
   in memory. A new UI state gets a scenario in `SCENARIOS` (`fake/index.ts`), never a test mock.
   Add a `fake/*.test.ts` case when the fake has logic of its own.
6. **Hook** in `app/src/api/queries.ts`: components never `invoke` (ESLint refuses it outside
   `src/api/core.ts`). Mutations invalidate what they affect; `{ silent: true }` only when the
   screen shows the error inline.
7. **Docs**: `docs/COMMANDS.md` (inputs, outputs, errors, effects). If it changes a decided
   behaviour, `docs/ARCHITECTURE.md` in the same commit.
8. **Release note** when user-visible: `app/release-notes/{fr,en}/<next version>.md`, both.

## Check

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cd app && npm run check
```

If the command touches files, IPC events, the artwork protocol or migrations, the real binary is
the only proof: `npx tauri build --no-bundle` then `npm run test:app` (close any running ygo.exe).

## Reference commit

`7cc7c93` (remove a Cardmarket product) touches every layer: core + V11 migration + command +
bindings + fake + queries + screen + i18n + COMMANDS/ARCHITECTURE/DESIGN + release notes.
