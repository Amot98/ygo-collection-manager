# app — the interface

React 19, TypeScript strict, Vite, **Tailwind CSS v4 on Radix primitives** (shadcn-style
components kept as our own code), TanStack Query and Router, i18next. The design is
[`docs/DESIGN.md`](../docs/DESIGN.md): principles, tokens, components, screens, states.

## Commands (from `app/`)

```bash
npm run dev:web        # in a browser, on the simulated core: the fast loop for screens
npm run check          # version, lint (0 warnings), style rule, typecheck, Vitest, Playwright
npm test               # Vitest only;  npm run test:e2e  Playwright only, Chromium (builds dist-web first)
npm run test:e2e:webkit   # the same screens on WebKit: not in `check`; run it before work on macOS or Linux
npm run test:app       # WebdriverIO on target/release/ygo.exe (npx tauri build --no-bundle first)
npx playwright test --update-snapshots   # a deliberate act: say so in the commit message
```

## The one door to the core

Components never call `invoke` or import `commands` (an ESLint rule refuses it outside
`src/api/core.ts`). They use the hooks in `src/api/queries.ts`, which call a **`CoreApi`** given by
`CoreProvider`. `CoreApi` is typed from the generated `src/bindings.ts` (`cargo test -p ygo`
regenerates it), so both implementations follow the Rust commands:

- `createTauriCore()` — the real one, errors normalised to `CoreError`.
- `createFakeCore()` (`src/api/fake/`) — the same contract **in memory**, with fixtures and
  **scenarios** (`?scenario=` in the web build, an option in tests): `first-launch`,
  `empty-collection`, `core-unavailable`, `save-error`, `import-failing`, `slow`,
  `update-available`, `themes-unavailable`, `missing-theme`, `backup-failing`, `genesys-missing`,
  `no-decks`. `?path=` opens a screen. A new UI state gets a scenario, not a mock in a test.

Mutations invalidate what they affect (`invalidateCollection`); errors are toasts translated by
`ErrorCode` (`api/notify.ts`), except `{ silent: true }` calls whose screen shows the error inline
(forms, imports). A form keeps its input until the core has answered, and keeps it on failure.

Window-only features go through small helpers with a web-build stand-in, so screens stay testable:
`lib/files.ts` (native file dialogs; a prompt in the web build), `lib/window.ts` (close request),
`lib/external.ts` (links: only the URLs allowed in `src-tauri/capabilities`).

## Styling rules (Tailwind v4)

- **Tokens are the only values.** `src/theme/tokens.json` → `scripts/build-tokens.mjs` →
  `src/theme/tokens.css` (generated, never edited, git-ignored) → semantic utilities in
  `src/theme/index.css` (`bg-paper`, `text-fg-secondary`, `border-border-active`, `text-h2`,
  `shadow-e2`, `w-sidebar`, `w-database-aside`…). Tailwind's own palette, fonts and sizes are
  reset: `bg-red-500` does not exist.
- **A background colour is never a text colour**: coloured text uses the `*-text` tokens.
- **No arbitrary values, inline design styles or `@apply` outside `src/theme/`**:
  `scripts/check-styles.mjs` (part of `npm run lint`) refuses hex colours, `[13px]`-style values and
  `style={{…}}`. A real exception (a progress bar's width) carries `style-check: allow` on its line.
  A layout dimension that recurs becomes a named token in `index.css`.
- **Theme and mode are `data-theme` / `data-mode` on `<html>`**: switching changes colours only,
  without a React render.
- Components: generic ones in `components/ui/` (Radix + `cva` + `cn()`), the design's domain
  components in `components/domain/` (`RarityBadge`, `PrintingDetails`, `Price`, `CardThumb`…),
  screens in `features/<screen>/`. Reuse before adding; `/__gallery` shows every domain component
  in every variant (and is screenshot-tested). Prettier orders the classes.

## Text and accessibility

- **French is the reference** (`i18n/fr.ts`); `en.ts` must have exactly the same keys (tested).
  Card vocabulary (rarities, frames, types…) is in `vocabulary.*.ts`. Never write a user-facing
  string in a component.
- Information is never carried by colour alone (a code, a label or an icon goes with it); every
  icon-only button has an `aria-label`; amounts use `tabular-nums`.
- Playwright runs axe on every screen and dialog: **zero serious or critical violation**. Text in
  `text-fg-disabled` is for disabled controls only — it fails contrast as readable text.

## Tests (by layer)

| Layer | Where | What |
|---|---|---|
| Logic and components | `src/**/*.test.ts(x)`, Vitest + Testing Library | search params ↔ filters, formatting, progress, domain components' accessible names, forms sending only what was filled, i18n key parity, error-code coverage, token contrast |
| Screens | `e2e/*.spec.ts`, Playwright on `dist-web`: Chromium in `check` (WebView2, the engine shipped), WebKit with `test:e2e:webkit` | every screen and state (docs/DESIGN.md) through its scenario, keyboard paths, axe, screenshots in the 4 theme × mode combinations and at 1280 px (`e2e/__screenshots__`, committed; the clock is frozen) |
| Real application | `e2e-app/specs/*.ts`, WebdriverIO + tauri-driver on the release binary | IPC, database, artwork protocol, migration, close guard, one path through the UI from first launch to a card in the collection; each spec gets a fresh temporary `YGO_HOME` and a local upstream stand-in (`e2e-app/upstream.ts`) |

Vitest's on-disk module cache is off (`fsModuleCache: false`): it once served a stale setup file.
