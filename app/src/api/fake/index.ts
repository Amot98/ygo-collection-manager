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
  DatabaseRarity,
  FilterScope,
  Settings_Serialize as Settings,
  SettingsPatch_Deserialize as SettingsPatch,
  ThemeLibrary_Serialize as ThemeLibrary,
} from "@/bindings";
import { CoreError, type CoreApi } from "@/api/core";
import { FakeDatabase } from "@/api/fake/database";
import { FakeCollection } from "@/api/fake/collection";
import { FakeDecks } from "@/api/fake/decks";
import { SAMPLE_COLLECTION } from "@/api/fake/fixtures";
import { FakeScan, PHONE_CAMERA, SAMPLE_SCAN_PHOTOS } from "@/api/fake/scan";
import { FakeThemes, SAMPLE_THEMES } from "@/api/fake/themes";
import { FakeWants } from "@/api/fake/wants";

/** The settings file as `exportSettings` writes it. */
type SettingsFile = {
  format?: string;
  version?: number;
  preferences?: Pick<
    Settings,
    "uiLanguage" | "cardLanguage" | "mode" | "theme" | "checkUpdates" | "backupDir"
  > & { statsCharts?: Partial<Settings["statsCharts"]>; genesysCap?: number; priceAlertPercent?: number };
  themes?: ThemeLibrary;
  savedFilters?: { scope: FilterScope; name: string; state: unknown; createdAt?: string }[];
};

/** The corrections file as the backup writes it. */
type CorrectionsFile = {
  format?: string;
  version?: number;
  printings?: { passcode: number; setCode: string; number: string; rarity: DatabaseRarity; action: string }[];
  priceRarities?: { idProduct: number; rarity: DatabaseRarity }[];
  removedProducts?: { idProduct: number; removedAt: string }[];
};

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
  "genesys-missing",
  "no-decks",
  "scan-inbox",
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

/** Every statistic as bars, as the core reads a missing one. */
export const DEFAULT_STATS_CHARTS: Settings["statsCharts"] = {
  rarity: "bars",
  language: "bars",
  condition: "bars",
  set: "bars",
  archetype: "bars",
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
  scanDir: null,
  statsCharts: DEFAULT_STATS_CHARTS,
  genesysCap: 100,
  priceAlertPercent: 10,
  deckSheetPlayer: null,
};

export type FakeCore = CoreApi & {
  readonly collection: FakeCollection;
  readonly database: FakeDatabase;
  readonly decks: FakeDecks;
  readonly wants: FakeWants;
};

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

  const database = new FakeDatabase(
    collection,
    fresh,
    options.importStep,
    fresh || scenario === "genesys-missing",
  );
  const decks = new FakeDecks(
    database,
    fresh || scenario === "no-decks",
    () => settings.cardLanguage,
    collection.files,
  );
  const wants = new FakeWants(database, collection, fresh || scenario === "empty-collection");
  const themes = new FakeThemes(options.themes ?? (fresh ? [] : SAMPLE_THEMES), () =>
    new Date().toISOString().replace("Z", "000Z"),
  );
  // `scan-inbox`: the phone's camera folder is watched, and photos wait.
  if (scenario === "scan-inbox") settings = { ...settings, scanDir: PHONE_CAMERA };
  const scan = new FakeScan(() => settings.scanDir, scenario === "scan-inbox" ? SAMPLE_SCAN_PHOTOS : []);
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
    // Next to the CSV, the corrections (`corrections_file.rs`), which « Restaurer les corrections » reads.
    const file: CorrectionsFile = {
      format: "ygo-corrections",
      version: 1,
      printings: database.printingCorrectionList(),
      removedProducts: database.prices.removedProducts.map((idProduct) => ({ idProduct, removedAt: now() })),
    };
    collection.files.set(
      `${dir.replaceAll("\\", "/")}/ygo-corrections.json`,
      `${JSON.stringify(file, null, 2)}\n`,
    );
    return backupStatus();
  };
  // The settings file (`crates/ygo-core/src/settings_file.rs`), in the simulated files.
  const exportSettings = (path: string) => {
    const library = themes.list();
    const savedFilters = collection.allFilters().map((f) => ({
      scope: f.scope,
      name: f.name,
      state: JSON.parse(f.state) as unknown,
      createdAt: f.createdAt,
    }));
    const file = {
      format: "ygo-settings",
      version: 1,
      appVersion: appInfo.version,
      exportedAt: now(),
      preferences: {
        uiLanguage: settings.uiLanguage,
        cardLanguage: settings.cardLanguage,
        mode: settings.mode,
        theme: settings.theme,
        checkUpdates: settings.checkUpdates,
        backupDir: settings.backupDir,
        statsCharts: settings.statsCharts,
        genesysCap: settings.genesysCap,
        priceAlertPercent: settings.priceAlertPercent,
      },
      themes: library,
      savedFilters,
    };
    collection.files.set(path, `${JSON.stringify(file, null, 2)}\n`);
    return { themes: library.themes.length, savedFilters: savedFilters.length };
  };
  // The corrections file (`crates/ygo-core/src/corrections_file.rs`), from the simulated files.
  const importCorrections = (path: string) => {
    const text = collection.files.get(path);
    if (text === undefined) throw new CoreError({ code: "FILE_IO", message: "File not found", fields: [] });
    const refuse = (path: string, code: string) =>
      new CoreError({
        code: "CORRECTIONS_FILE_INVALID",
        message: "Not a corrections file",
        fields: [{ path, code }],
      });
    let file: CorrectionsFile;
    try {
      file = JSON.parse(text) as CorrectionsFile;
    } catch {
      throw new CoreError({ code: "CORRECTIONS_FILE_INVALID", message: "The file is not JSON", fields: [] });
    }
    if (file?.format !== "ygo-corrections") throw refuse("format", "invalid");
    if ((file.version ?? 0) > 1) throw refuse("version", "too_new");
    const printings = database.restorePrintings(file.printings ?? []);
    // The simulated prices know only their own products: another is left out.
    let priceRarities = 0;
    for (const r of file.priceRarities ?? []) {
      try {
        database.prices.choose(r.idProduct, r.rarity);
        priceRarities += 1;
      } catch {
        // counted as skipped
      }
    }
    let removedProducts = 0;
    for (const r of file.removedProducts ?? []) {
      try {
        database.prices.remove(r.idProduct);
        removedProducts += 1;
      } catch {
        // counted as skipped
      }
    }
    const lines =
      (file.printings?.length ?? 0) + (file.priceRarities?.length ?? 0) + (file.removedProducts?.length ?? 0);
    return {
      printings,
      priceRarities,
      removedProducts,
      skipped: lines - printings - priceRarities - removedProducts,
    };
  };
  const importSettings = (path: string) => {
    const text = collection.files.get(path);
    if (text === undefined) throw new CoreError({ code: "FILE_IO", message: "File not found", fields: [] });
    const refuse = (path: string, code: string) =>
      new CoreError({
        code: "SETTINGS_FILE_INVALID",
        message: "Not a settings file",
        fields: [{ path, code }],
      });
    let file: SettingsFile;
    try {
      file = JSON.parse(text) as SettingsFile;
    } catch {
      throw new CoreError({ code: "SETTINGS_FILE_INVALID", message: "The file is not JSON", fields: [] });
    }
    if (file?.format !== "ygo-settings") throw refuse("format", "invalid");
    if ((file.version ?? 0) > 1) throw refuse("version", "too_new");
    if (!file.preferences) throw refuse("preferences", "invalid");
    const library = {
      themes: file.themes?.themes ?? [],
      removedBuiltins: file.themes?.removedBuiltins ?? [],
    };
    themes.replace(library);
    collection.replaceFilters(
      (file.savedFilters ?? []).map((f) => ({
        scope: f.scope,
        name: f.name,
        state: JSON.stringify(f.state),
        createdAt: f.createdAt ?? now(),
      })),
    );
    const p = file.preferences;
    // Folders that exist, in the simulated computer: those under C:/ or G:/.
    const missing = p.backupDir && !/^[CG]:/i.test(p.backupDir) ? p.backupDir : null;
    settings = {
      ...settings,
      uiLanguage: p.uiLanguage,
      cardLanguage: p.cardLanguage,
      mode: p.mode,
      theme: themes.exists(p.theme) ? p.theme : (themes.available()[0] ?? "darkMagician"),
      checkUpdates: p.checkUpdates,
      backupDir: missing ? null : p.backupDir,
      statsCharts: { ...DEFAULT_STATS_CHARTS, ...p.statsCharts },
      genesysCap: p.genesysCap ?? 100,
      priceAlertPercent: Math.min(1000, Math.max(1, p.priceAlertPercent ?? 10)),
    };
    return {
      settings,
      themes: library.themes.length,
      savedFilters: file.savedFilters?.length ?? 0,
      backupDirMissing: missing,
    };
  };
  const updateListeners = new Set<(progress: { downloaded: number; total: number | null }) => void>();

  return {
    collection,
    database,
    decks,
    wants,
    getAppInfo: () => call(() => appInfo),
    getSettings: () => call(() => settings),
    updateSettings: (patch: SettingsPatch) =>
      call(() => {
        if (patch.genesysCap != null && (patch.genesysCap < 0 || patch.genesysCap > 10_000)) {
          throw new CoreError({
            code: "VALIDATION",
            message: "Genesys cap out of range",
            fields: [{ path: "genesysCap", code: "max", value: "10000" }],
          });
        }
        if (
          patch.priceAlertPercent != null &&
          (patch.priceAlertPercent < 1 || patch.priceAlertPercent > 1000)
        ) {
          const low = patch.priceAlertPercent < 1;
          throw new CoreError({
            code: "VALIDATION",
            message: "Price alert threshold out of range",
            fields: [{ path: "priceAlertPercent", code: low ? "min" : "max", value: low ? "1" : "1000" }],
          });
        }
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
          if (
            value === null &&
            key !== "formPreset" &&
            key !== "backupDir" &&
            key !== "scanDir" &&
            key !== "deckSheetPlayer"
          )
            continue;
          if (key === "scanDir" && value !== null && value !== settings.scanDir) scan.reset();
          (next as Record<string, unknown>)[key] =
            key === "statsCharts" ? { ...DEFAULT_STATS_CHARTS, ...(value as object) } : value;
        }
        settings = next;
        return settings;
      }),
    openDataDir: () => call(() => null),
    getBackupStatus: () => call(() => backupStatus()),
    backupNow: () => call(backupNow),
    exportSettings: (path) => call(() => exportSettings(path)),
    importSettings: (path) => call(() => importSettings(path), write),
    importCorrections: (path) => call(() => importCorrections(path), write),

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
    getCollectionValueHistory: (q, ask, filters) => call(() => collection.valueHistory(q, ask, filters)),
    getSetCompletion: (q, ask, filters) => call(() => collection.setCompletion(q, ask, filters)),
    getCollectionBreakdown: (q, ask, filters) => call(() => collection.breakdown(q, ask, filters)),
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
    recognizeCardPhoto: (path, lang) => call(() => database.recognizePhoto(path, lang)),
    listSavedFilters: (scope) => call(() => collection.listFilters(scope)),
    saveFilter: (filter) => call(() => collection.saveFilter(filter), write),
    deleteSavedFilter: (id) => call(() => collection.deleteFilter(id), write),

    getHistory: (limit) => call(() => collection.history(limit)),
    undo: () => call(() => collection.undo(), write),
    redo: () => call(() => collection.redo(), write),
    rewindTo: (changeId) => call(() => collection.rewindTo(changeId), write),
    revertChange: (changeId) => call(() => collection.revertChange(changeId), write),

    searchDatabase: (query) => call(() => database.search(query)),
    autocompleteCards: (q, lang, limit) => call(() => database.autocomplete(q, lang, limit)),
    getCard: (passcode, lang) => call(() => database.card(passcode, lang)),
    listSets: () => call(() => database.listSets()),
    listDatabaseArchetypes: () => call(() => database.archetypes()),
    getDatabaseStatus: () => call(() => database.status()),
    startDatabaseImport: (request) =>
      call(() => database.startImport(request, { fail: scenario === "import-failing" }), write),
    cancelImport: (jobId) => call(() => database.cancel(jobId)),
    listImportJobs: (kind) => call(() => database.listJobs(kind ?? null)),
    addPrinting: (printing) => call(() => database.addPrinting(printing), write),
    removePrinting: (printing) => call(() => database.removePrinting(printing), write),
    onImportJobUpdated: async (listener) => database.onJob(listener),

    getScanInbox: () => call(() => scan.inbox()),
    settleScanPhoto: (name) => call(() => (scan.settle(name), null), write),
    retryScanPhoto: (name) => call(() => (scan.retry(name), null), write),
    onScanInboxUpdated: async (listener) => scan.listen(listener),

    listDecks: () => call(() => decks.list()),
    getDeck: (id) => call(() => decks.get(id)),
    createDeck: (deck) => call(() => decks.create(deck, now()), write),
    updateDeck: (id, deck) => call(() => decks.update(id, deck, now()), write),
    duplicateDeck: (id, name) => call(() => decks.duplicate(id, name, now()), write),
    deleteDeck: (id) => call(() => decks.delete(id), write),
    getDeckCards: (passcodes, lang) => call(() => database.deckCards(passcodes, lang)),
    readDeckFile: (path) => call(() => decks.readFile(path)),
    writeDeckFile: (path, text) => call(() => decks.writeFile(path, text)),
    writeDeckSheet: (sheet, path) => call(() => decks.writeSheet(sheet, path)),

    listWants: (lang) => call(() => wants.list(lang)),
    addWants: (input) => call(() => wants.add(input, now()), write),
    updateWant: (id, want) => call(() => wants.update(id, want, now()), write),
    deleteWants: (ids) => call(() => wants.delete(ids), write),

    inspectPriceFile: (path) => call(() => database.prices.inspect(path)),
    importPrices: (request) => call(() => database.importPrices(request), write),
    downloadPrices: () => call(() => database.downloadPrices({ fail: scenario === "import-failing" }), write),
    getCardPrices: (passcode) => call(() => database.prices.cardPrices(passcode)),
    getBestPrices: (passcodes, setCode) => call(() => database.prices.best(passcodes, setCode)),
    choosePriceRarity: (idProduct, rarity) => call(() => database.prices.choose(idProduct, rarity), write),
    removePriceProduct: (idProduct) => call(() => database.prices.remove(idProduct), write),
    restorePriceProduct: (idProduct) => call(() => database.prices.restore(idProduct), write),
    getPriceMoves: (lang) => call(() => collection.priceMoves(lang, settings.priceAlertPercent)),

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
