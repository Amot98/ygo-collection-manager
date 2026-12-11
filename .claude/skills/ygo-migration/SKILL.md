---
name: ygo-migration
description: Write a SQLite schema or data migration for ygo (crates/ygo-core/src/storage/migrations, V13 onward) and prove it on a copy of a real database. Use when a table, column, index or FTS row changes, or when rows already imported or saved must be rewritten.
---

# A migration

Shipped databases are on users' disks; an installed copy runs every migration once, at launch,
and cannot be rolled back.

## Rules

- **Append-only.** Never edit a shipped `V*.sql`. Next file: `V<n+1>__<what_it_does>.sql`.
- Register it in `crates/ygo-core/src/storage/mod.rs` (the `include_str!` list), in order.
- A database written by a newer version is refused with `DATABASE_TOO_NEW`: nothing to do, but do
  not break that check.
- `fold()` is an SQL function registered by the core: a migration that writes sort columns uses it
  like the code does.
- FTS rows are keyed by `passcode * 8 + language slot`, written in the same transaction as the
  rows. A migration that changes names must rewrite the FTS rows too.
- Data the user corrected (printing corrections, chosen rarities, removed products) survives:
  check `database/corrections.rs`, `prices/choices.rs` before deleting rows.
- Update `docs/ARCHITECTURE.md` §5 (the list of migrations and what each does).

## Test

1. A unit test in the owning module: a database at the previous version with the rows the
   migration targets, migrated, then asserted.
2. **On a copy of a real database** — never the real `~/.ygo`:

```powershell
$tmp = Join-Path $env:TEMP "ygo-migration-check"
New-Item -ItemType Directory -Force $tmp | Out-Null
Copy-Item "$HOME\.ygo\ygo.sqlite" $tmp   # read-only copy; ask the owner first
$env:YGO_HOME = $tmp
cargo run -p ygo-cli -- <command>       # any command opens and migrates the copy
```

Compare row counts before and after with the same `ygo-cli` command. Ask the owner before
copying their database, and delete the copy afterwards.

3. If the migration runs at startup on the real binary path, `npm run test:app` covers it (each
   spec gets a fresh `YGO_HOME`).
