---
name: ygo-vocabulary
description: Add or change a value of ygo's card vocabulary — a rarity (Platinum Rare, Overframe…), a language, a condition, an edition, a frame or card type — or an upstream label alias (YGOPRODeck, Cardmarket). Use whenever a wire enum in crates/ygo-core/src/vocabulary.rs changes.
---

# A vocabulary value

A value lives in about ten places, Rust and TypeScript. `6cea5be` (Overframe) and `79d2cee`
(Platinum Rare) are the reference commits: `git show --stat` them first.

## Checklist (a rarity)

- [ ] `crates/ygo-core/src/vocabulary.rs` — the constant, its order, its upstream aliases.
      Order matters: rarity, language and condition sort by vocabulary order, not alphabetically.
- [ ] `crates/ygo-core/src/collection/search.rs` — sort order / filter mapping.
- [ ] `crates/ygo-core/src/search_reading/lexicon.rs` — a French and an English word (and its code)
      for the search assistant; `the_lexicon_covers_the_vocabulary_in_both_languages` fails until then.
- [ ] `crates/ygo-core/src/prices/rarity.rs` — Cardmarket product rarity.
- [ ] `crates/ygo-core/src/database/store.rs` + `database/tests.rs` — when the import must read it
      (an upstream label), with a canned-file test.
- [ ] `cargo test -p ygo` → `app/src/bindings.ts`.
- [ ] `app/src/domain/vocabulary.ts` — order and short code (badge).
- [ ] `app/src/i18n/vocabulary.fr.ts` and `vocabulary.en.ts` — same keys (parity is tested).
- [ ] `app/src/theme/rarity.css` — the badge's finish. Tokens only; information never by colour
      alone (the code goes with it).
- [ ] `docs/ARCHITECTURE.md` — « Raretés amont » if the import behaviour changes.
- [ ] A migration only if rows already imported must change (see `ygo-migration`).
- [ ] Release notes, fr and en.

## Screenshots

The `/__gallery` screenshot shows every badge, so it changes. Run
`cd app && npx playwright test visual --update-snapshots`, look at the new PNGs, and **say in the
commit message** that the gallery screenshots were updated on purpose. Never update other
screenshots in the same move without looking at each.

## Decisions to ask the owner

Whether a rarity is read from upstream or only chosen by the user (Overframe), and its badge code.
Behaviour decided by the owner is written down in ARCHITECTURE.md; do not guess it.
