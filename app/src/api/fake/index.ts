/**
 * The simulated core: every command, in memory, in TypeScript.
 *
 * It runs the front without Rust — `npm run dev:web`, Vitest, Playwright — and accepts a
 * scenario (`?scenario=…` in the web build, an option in tests) to reproduce each UI state of
 * the screen states on demand. It follows the contract because it is typed by it; it does not
 * replace the real core, whose behaviour is verified by `cargo test`.
 */
import type {
  AppInfo,
  BackupStatus_Serialize as BackupStatus,
  CustomTheme_Serialize as CustomTheme,
  CollectionCard_Serialize as CollectionCard,
  Settings_Serialize as Settings,
  SettingsPatch_Deserialize as SettingsPatch,
} from "@/bindings";
import { CoreError, type CoreApi } from "@/api/core";
import { FakeCatalogue } from "@/api/fake/catalogue";
import { FakeCollection } from "@/api/fake/collection";
import { SAMPLE_COLLECTION } from "@/api/fake/fixtures";
import { FakeThemes, SAMPLE_THEMES } from "@/api/fake/themes";

export const SCENARIOS = [
  "default",
  "first-launch",
  "empty-collection",
  "core-unavailable",
  "save-error",
  "import-failing",
  "slow",
  "update-available",
  "themes-unavailable",
  "missing-theme",
  "backup-failing",
] as const;
export type Scenario = (typeof SCENARIOS)[number];

export const isScenario = (value: string | null | undefined): value is Scenario =>
  (SCENARIOS as readonly string[]).includes(value ?? "");

export type FakeCoreOptions = {
  scenario?: Scenario;
  /** Milliseconds added to every call; `slow` defaults it to 1500. */
  latency?: number;
  settings?: Partial<Settings>;
  /** The collection to start from; the sample collection by default. */
  collection?: CollectionCard[];
  /** Simulated files the CSV commands read and write, by path. */
  files?: Map<string, string>;
  /** Milliseconds per simulated import step (400 by default). */
  importStep?: number;
  /** The custom themes to start from; the sample theme « Écarlate » by default. */
  themes?: CustomTheme[];
};

export const DEFAULT_SETTINGS: Settings = {
  uiLanguage: "fr",
  cardLanguage: "fr",
  theme: "darkMagician",
  mode: "dark",
  formPreset: null,
  welcomeSeen: true,
  checkUpdates: true,
  backupDir: null,
};

export type FakeCore = CoreApi & { readonly collection: FakeCollection; readonly catalogue: FakeCatalogue };

export function createFakeCore(options: FakeCoreOptions = {}): FakeCore {
  const scenario = options.scenario ?? "default";
  const fresh = scenario === "first-launch";
  const latency = options.latency ?? (scenario === "slow" ? 1500 : 0);
  let settings: Settings = {
    ...DEFAULT_SETTINGS,
    ...(fresh ? { welcomeSeen: false } : {}),
    ...options.settings,
  };
  const emptyAtStart = fresh || scenario === "empty-collection";
  const collection = new FakeCollection(
    options.collection ?? (emptyAtStart ? [] : SAMPLE_COLLECTION),
    options.files,
  );

  const catalogue = new FakeCatalogue(collection, fresh, options.importStep);
  const themes = new FakeThemes(options.themes ?? (fresh ? [] : SAMPLE_THEMES), () =>
    new Date().toISOString().replace("Z", "000Z"),
  );
  // `missing-theme`: the preferences name a custom theme that is no longer there.
  if (scenario === "missing-theme") settings = { ...settings, theme: "0193a3c4-0000-7000-8000-000000000000" };

  const appInfo: AppInfo = {
    version: "1.0.0",
    dataDir: "C:\\Users\\demo\\.ygo",
    firstLaunch: fresh,
    integrityOk: true,
  };

  /** Simulates the IPC: async, optional latency, structured-cloned results, the failing scenarios. */
  async function call<T>(produce: () => T, { write = false } = {}): Promise<T> {
    if (latency > 0) await new Promise((resolve) => setTimeout(resolve, latency));
    if (scenario === "core-unavailable") {
      throw new CoreError({ code: "INTERNAL", message: "The core is not responding", fields: [] });
    }
    if (write && scenario === "save-error") {
      throw new CoreError({ code: "INTERNAL", message: "Simulated failure while saving", fields: [] });
    }
    return structuredClone(produce());
  }
  const write = { write: true };
  const now = () => new Date().toISOString().replace("Z", "000Z");

  // The automatic backup: a folder in the preferences, the last attempt here. `backup-failing`:
  // the folder is chosen but cannot be written (a drive unplugged).
  let backup: BackupStatus = {
    dir: settings.backupDir,
    lastBackupAt: scenario === "backup-failing" ? "2026-12-01T18:30:00.000000Z" : null,
    rows: scenario === "backup-failing" ? collection.summary().rows : null,
    failedAt: scenario === "backup-failing" ? "2026-12-02T09:15:00.000000Z" : null,
  };
  if (scenario === "backup-failing" && !settings.backupDir) {
    settings = { ...settings, backupDir: "G:\\Mon Drive\\ygo" };
    backup.dir = settings.backupDir;
  }
  const backupStatus = (): BackupStatus =>
    backup.dir === settings.backupDir
      ? { ...backup, dir: settings.backupDir }
      : { dir: settings.backupDir, lastBackupAt: null, rows: null, failedAt: null };
  const backupNow = (): BackupStatus => {
    const dir = settings.backupDir;
    if (!dir) {
      throw new CoreError({
        code: "VALIDATION",
        message: "No backup folder is chosen",
        fields: [{ path: "backupDir", code: "required" }],
      });
    }
    const previous = backupStatus();
    if (scenario === "backup-failing") {
      backup = { ...previous, dir, failedAt: now() };
      throw new CoreError({ code: "FILE_IO", message: "Backup folder not found", fields: [] });
    }
    backup = { dir, lastBackupAt: now(), rows: collection.summary().rows, failedAt: null };
    return backupStatus();
  };
  const updateListeners = new Set<(progress: { downloaded: number; total: number | null }) => void>();

  return {
    collection,
    catalogue,
    getAppInfo: () => call(() => appInfo),
    getSettings: () => call(() => settings),
    updateSettings: (patch: SettingsPatch) =>
      call(() => {
        if (patch.theme != null && !themes.exists(patch.theme)) {
          throw new CoreError({
            code: "VALIDATION",
            message: "Unknown theme",
            fields: [{ path: "theme", code: "unknown_value", value: patch.theme }],
          });
        }
        const next = { ...settings };
        for (const [key, value] of Object.entries(patch) as [keyof Settings, unknown][]) {
          if (value === undefined) continue;
          if (value === null && key !== "formPreset" && key !== "backupDir") continue;
          (next as Record<string, unknown>)[key] = value;
        }
        settings = next;
        return settings;
      }),
    openDataDir: () => call(() => null),
    getBackupStatus: () => call(() => backupStatus()),
    backupNow: () => call(backupNow),

    listThemes: () =>
      call(() => {
        if (scenario === "themes-unavailable")
          throw new CoreError({ code: "INTERNAL", message: "Simulated failure while reading", fields: [] });
        return themes.list();
      }),
    createTheme: (theme) => call(() => themes.create(theme), write),
    updateTheme: (id, theme) => call(() => themes.update(id, theme), write),
    deleteTheme: (id) =>
      call(() => {
        const { record, fallback } = themes.delete(id);
        if (settings.theme === id) settings = { ...settings, theme: fallback };
        return record;
      }, write),
    restoreTheme: (theme) =>
      call(
        () =>
          themes.restore({
            ...theme,
            overrides: { dark: theme.overrides?.dark ?? {}, light: theme.overrides?.light ?? {} },
          }),
        write,
      ),
    resetBuiltinTheme: (id) => call(() => themes.resetBuiltin(id), write),

    getCollectionSummary: () => call(() => collection.summary()),
    searchCollection: (query) => call(() => collection.search(query)),
    addCard: (card) => call(() => collection.addCard(card), write),
    addCards: (cards) => call(() => collection.addCards(cards), write),
    updateCard: (id, expectedVersion, card) =>
      call(() => collection.updateCard(id, expectedVersion, card), write),
    bulkUpdateCards: (update) => call(() => collection.bulkUpdate(update), write),
    deleteCard: (id) => call(() => collection.deleteCard(id), write),
    deleteCards: (ids) => call(() => collection.deleteCards(ids), write),
    getOwnership: (passcodes) => call(() => collection.ownership(passcodes)),
    listCollectionArchetypes: () => call(() => collection.archetypes()),
    listCollectionSets: () => call(() => collection.sets()),
    importCollectionCsv: (path, mode) => call(() => collection.importCsv(path, mode), write),
    exportCollectionCsv: (path) => call(() => collection.exportCsv(path)),
    listSavedFilters: (scope) => call(() => collection.listFilters(scope)),
    saveFilter: (filter) => call(() => collection.saveFilter(filter), write),
    deleteSavedFilter: (id) => call(() => collection.deleteFilter(id), write),

    getHistory: (limit) => call(() => collection.history(limit)),
    undo: () => call(() => collection.undo(), write),
    redo: () => call(() => collection.redo(), write),
    rewindTo: (changeId) => call(() => collection.rewindTo(changeId), write),
    revertChange: (changeId) => call(() => collection.revertChange(changeId), write),

    searchCatalogue: (query) => call(() => catalogue.search(query)),
    autocompleteCards: (q, lang, limit) => call(() => catalogue.autocomplete(q, lang, limit)),
    getCard: (passcode, lang) => call(() => catalogue.card(passcode, lang)),
    listSets: () => call(() => catalogue.listSets()),
    listCatalogueArchetypes: () => call(() => catalogue.archetypes()),
    getCatalogueStatus: () => call(() => catalogue.status()),
    startCatalogueImport: (request) =>
      call(() => catalogue.startImport(request, { fail: scenario === "import-failing" }), write),
    cancelImport: (jobId) => call(() => catalogue.cancel(jobId)),
    listImportJobs: (kind) => call(() => catalogue.listJobs(kind ?? null)),
    onImportJobUpdated: async (listener) => catalogue.onJob(listener),

    inspectPriceFile: (path) => call(() => catalogue.prices.inspect(path)),
    importPrices: (request) => call(() => catalogue.importPrices(request), write),
    getCardPrices: (passcode) => call(() => catalogue.prices.cardPrices(passcode)),
    getBestPrices: (passcodes, setCode) => call(() => catalogue.prices.best(passcodes, setCode)),

    // `update-available` offers 1.1.0; installing downloads in four steps, then « restarts »
    // (sets `window.__ygoUpdated`, which the browser tests read).
    checkUpdate: () =>
      call(() =>
        scenario === "update-available"
          ? {
              version: "1.1.0",
              currentVersion: "1.0.0",
              date: "2026-12-20T10:00:00Z",
              // As release.ps1 writes it: French, a `---` line, English.
              notes:
                "### Nouveautés\n\n- **Thèmes personnalisés** : créez vos propres thèmes.\n- Corrections.\n\n---\n\n" +
                "### New\n\n- **Custom themes**: make your own themes.\n- Fixes.",
            }
          : null,
      ),
    installUpdate: async () => {
      if (scenario !== "update-available")
        throw new CoreError({ code: "UPDATE_FAILED", message: "No newer version to install", fields: [] });
      const total = 4_000_000;
      for (let downloaded = 1_000_000; downloaded <= total; downloaded += 1_000_000) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        for (const listener of updateListeners) listener({ downloaded, total });
      }
      (globalThis as { __ygoUpdated?: boolean }).__ygoUpdated = true;
      return null;
    },
    onUpdateProgress: async (listener) => {
      updateListeners.add(listener);
      return () => updateListeners.delete(listener);
    },
  };
}
