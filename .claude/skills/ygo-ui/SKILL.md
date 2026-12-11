---
name: ygo-ui
description: Build or change a screen, dialog or component of the ygo interface (app/src) within its design system — tokens, Radix components, i18n fr/en, accessibility, simulated-core scenarios and Playwright screenshots. Use for any change under app/src/features, app/src/components or app/src/theme.
---

# A change in the interface

Read `docs/DESIGN.md` for the screen concerned before writing. The rules below are enforced by
tools; knowing them first avoids a failing `npm run check`.

## Before writing

- **Reuse**: `components/ui/` (generic, Radix + `cva` + `cn()`), `components/domain/`
  (`RarityBadge`, `PrintingDetails`, `Price`, `CardThumb`…). `/__gallery` shows them all.
- **Data** only through hooks in `src/api/queries.ts`. A new state to show = a scenario in
  `src/api/fake/index.ts` (`SCENARIOS`), opened with `?scenario=…&path=…`.

## Styling (refused by `npm run lint` otherwise)

- Tokens only: `src/theme/tokens.json` → generated `tokens.css` (never edited) → semantic
  utilities in `src/theme/index.css`. No `bg-red-500`, no `[13px]`, no hex, no `style={{…}}`
  (a real exception carries `style-check: allow` on its line). A recurring dimension becomes a
  named token.
- A background colour is never a text colour: coloured text uses `*-text` tokens.
- Theme and mode switch colours only (`data-theme` / `data-mode`): no React state for them.

## Text and accessibility

- No user-facing string in a component: `i18n/fr.ts` (reference) and `en.ts`, same keys.
- Icon-only buttons have an `aria-label`; amounts use `tabular-nums`; information is never carried
  by colour alone; `text-fg-disabled` only on disabled controls.
- Keyboard: Enter / Ctrl+Enter / Escape conventions of forms (ARCHITECTURE.md « Formulaire »).

## Tests

- Logic and accessible names: Vitest next to the file.
- The screen: `app/e2e/<screen>.spec.ts` through its scenario, keyboard path, axe (zero serious or
  critical). Screenshots cover 4 theme × mode at 1280 px, clock frozen.
- `npx playwright test --update-snapshots` is deliberate: run it only for the specs you changed,
  open every changed PNG, and name the update in the commit message.

## See it

`cd app && npm run dev:web` → `http://localhost:5173/?scenario=<name>&path=<route>`.
Release note (fr + en) when the change is visible.
