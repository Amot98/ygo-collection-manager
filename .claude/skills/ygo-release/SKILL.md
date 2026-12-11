---
name: ygo-release
description: Prepare and publish a ygo release (version bump, release notes fr/en, release.ps1, GitHub release that installed copies update from). Only when the owner asks for a release.
disable-model-invocation: true
---

# Releasing ygo X.Y.Z

Publishing is outward-facing: every installed copy offers the update. Confirm the version and
whether to publish (`-Publish`) with the owner before step 5.

## Before

- `main` holds every change, tree clean (release.ps1 refuses untracked files; Claude worktrees are
  excluded via `.git/info/exclude`).
- `app/release-notes/fr/X.Y.Z.md` and `en/X.Y.Z.md` exist, written for the user (what changed,
  not how), Markdown limited to `###`, `-`, paragraphs, `**bold**`, `` `code` ``. Same content in
  both languages. `check-version.mjs` refuses a version without both.
- No stray `ygo.exe`, `vite` or `vite preview` (port 4174) process: they lock the build and
  `npm ci`. Stop only the ones you started; ask about the others.
- `~/.tauri/ygo-updater.key` present (never read into the conversation, never committed).

## Steps

1. `node scripts/set-version.mjs X.Y.Z` (also updates app/package-lock.json; do **not** run
   `npm install --package-lock-only`).
2. `cargo metadata --format-version 1 > $null` so Cargo.lock carries the version.
3. Commit **"Release X.Y.Z"**: exactly Cargo.toml, Cargo.lock, app/package.json,
   app/package-lock.json (version lines only). No Claude attribution trailer.
4. `git push origin main` (the GitHub release targets that commit).
5. `scripts/release.ps1` (checks, build, signed installer, latest.json), then with `-Publish`
   once the owner agrees.

## After

Check the release page is public and `latest.json` lists X.Y.Z. `scripts/verify-update.mjs`
proves the update chain locally when the updater itself changed.
