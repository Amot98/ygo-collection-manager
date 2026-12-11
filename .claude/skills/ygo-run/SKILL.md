---
name: ygo-run
description: Launch ygo to see a change working — the interface alone on the simulated core in a browser, or the real desktop window on a throwaway data folder. Use when asked to run, start, try or screenshot the app; the built-in run skill looks for this project skill first.
---

# Running ygo

**Never on the real `~/.ygo`.** Always set `YGO_HOME` to a throwaway folder.

## The interface alone (fast loop, most changes)

```bash
cd app && npm run dev:web     # Vite, simulated core
```

Open `http://localhost:5173/` with `?scenario=<name>` (states listed in
`app/src/api/fake/index.ts`, `SCENARIOS`: first-launch, empty-collection, core-unavailable,
save-error, import-failing, slow, update-available, scan-inbox…) and `?path=<route>` to open a
screen. Stop the Vite process you started when done: a leftover `vite preview` locks
lightningcss and breaks the next `npm ci` in a release.

## The real window

```powershell
$env:YGO_HOME = Join-Path $env:TEMP "ygo-dev"
npx tauri dev
```

A first launch downloads the Database (network, a few minutes). For a run without network, point
`YGO_UPSTREAM_BASE` at a local stand-in (`app/e2e-app/upstream.ts` serves the canned files used by
the desktop tests).

ygo is single-instance: a running `ygo.exe` (an earlier run, a test) captures the launch. Close the
ones you started; ask before closing others.

## The built binary

`npx tauri build --no-bundle` → `target/release/ygo.exe`, what `npm run test:app` drives.
