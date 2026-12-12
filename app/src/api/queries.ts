/**
 * TanStack Query over the core. One hook per command the screens use; query keys live here and
 * nowhere else, so what a mutation invalidates is one checkable decision.
 *
 * Errors: a failed mutation shows its translated message as a toast unless the caller passes
 * `silent` (forms show it inline instead); failed queries are rendered by the screen that asked.
 */
import {
  useMutation,
  useQuery,
  useQueryClient,
  keepPreviousData,
  type QueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import type {
  AffectedDeck,
  BulkUpdate,
  CardLanguage,
  DatabaseImportRequest,
  DatabaseRarity,
  DatabaseQuery_Deserialize as DatabaseQuery,
  CollectionQuery_Deserialize as CollectionQuery,
  CollectionFilters_Deserialize as CollectionFilters,
  CustomTheme_Serialize as CustomTheme,
  Deck_Serialize as Deck,
  DeckInput_Deserialize as DeckInput,
  DeckSheetInput_Deserialize as DeckSheetInput,
  FilterScope,
  ImportJob_Serialize as ImportJob,
  ImportMode,
  PriceImportRequest,
  PriceMoves_Serialize as PriceMoves,
  PrintingInput,
  SaveFilter,
  SettingsPatch_Deserialize as SettingsPatch,
  Settings_Serialize as Settings,
  ThemeInput_Deserialize as ThemeInput,
  ThemeLibrary_Serialize as ThemeLibrary,
  UpsertCard_Deserialize as UpsertCard,
  WantInput_Deserialize as WantInput,
} from "@/bindings";
import { useCore } from "@/api/CoreProvider";
import { notifyError, notifySuccess } from "@/api/notify";
import i18n from "@/i18n";
import { availableThemes } from "@/theme/library";
import type { DeckCardInfo } from "@/features/decks/rules";

export const queryKeys = {
  appInfo: ["app-info"] as const,
  settings: ["settings"] as const,
  backup: ["backup"] as const,
  scanInbox: ["scanInbox"] as const,
  themes: ["themes"] as const,
  update: ["update"] as const,
  summary: ["collection", "summary"] as const,
  collection: (query: CollectionQuery) => ["collection", "search", query] as const,
  setCompletion: (q: string | null, filters: CollectionFilters) =>
    ["collection", "set-completion", q, filters] as const,
  breakdown: (q: string | null, filters: CollectionFilters) =>
    ["collection", "breakdown", q, filters] as const,
  valueHistory: (q: string | null, filters: CollectionFilters) =>
    ["collection", "value-history", q, filters] as const,
  collectionArchetypes: ["collection", "archetypes"] as const,
  collectionSets: ["collection", "sets"] as const,
  ownership: (passcodes: number[]) => ["collection", "ownership", passcodes] as const,
  savedFilters: (scope: FilterScope) => ["saved-filters", scope] as const,
  history: ["collection", "history"] as const,
  database: (query: DatabaseQuery) => ["database", "search", query] as const,
  autocomplete: (q: string, lang: CardLanguage) => ["database", "autocomplete", q, lang] as const,
  card: (passcode: number, lang: CardLanguage) => ["database", "card", passcode, lang] as const,
  databaseStatus: ["database", "status"] as const,
  sets: ["database", "sets"] as const,
  databaseArchetypes: ["database", "archetypes"] as const,
  cardPrices: (passcode: number) => ["prices", "card", passcode] as const,
  priceMoves: (lang: CardLanguage) => ["prices", "moves", lang] as const,
  importJobs: ["imports"] as const,
  decks: ["decks", "list"] as const,
  deck: (id: string) => ["decks", "deck", id] as const,
  deckCards: (passcodes: number[], lang: CardLanguage) => ["decks", "cards", passcodes, lang] as const,
  wants: (lang: CardLanguage) => ["wants", lang] as const,
};

/** After any change to the collection: everything that shows copies, values or history. */
export function invalidateCollection(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["collection"] }),
    // The Database shows ownership and the form shows « possédée ×n ».
    queryClient.invalidateQueries({ queryKey: ["database", "search"] }),
    queryClient.invalidateQueries({ queryKey: ["database", "card"] }),
    queryClient.invalidateQueries({ queryKey: ["database", "autocomplete"] }),
    // Decks show ownership: the list's « n/N » and the builder's Possession check.
    queryClient.invalidateQueries({ queryKey: ["decks"] }),
    // The wishlist shows the copies owned of each target.
    queryClient.invalidateQueries({ queryKey: ["wants"] }),
  ]);
}

type Silent = { silent?: boolean };

// ── application ─────────────────────────────────────────────────────────────────────────────

export function useAppInfo() {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.appInfo, queryFn: () => core.getAppInfo(), staleTime: Infinity });
}

export function useSettings() {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.settings, queryFn: () => core.getSettings(), staleTime: Infinity });
}

/** Preferences apply at once: the cache takes the core's answer, no refetch. */
export function useUpdateSettings() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsPatch) => core.updateSettings(patch),
    onSuccess: (settings, patch) => {
      queryClient.setQueryData(queryKeys.settings, settings);
      // The price alert threshold decides which moves the core lists.
      if (patch.priceAlertPercent != null)
        void queryClient.invalidateQueries({ queryKey: ["prices", "moves"] });
    },
    onError: notifyError,
  });
}

// ── themes ──────────────────────────────────────────────────────────────────────────────────

function upsertTheme(queryClient: QueryClient, theme: CustomTheme) {
  queryClient.setQueryData<ThemeLibrary>(queryKeys.themes, (library) => {
    const themes = library?.themes ?? [];
    return {
      removedBuiltins: (library?.removedBuiltins ?? []).filter((id) => id !== theme.id),
      themes: themes.some((t) => t.id === theme.id)
        ? themes.map((t) => (t.id === theme.id ? theme : t))
        : [...themes, theme],
    };
  });
}

/** What the core stores about themes: edited built-in ones and the user's own, and the built-in
 * ones removed. */
export function useThemeLibrary() {
  const core = useCore();
  // A failed read is retried by « Réessayer » only, not by each screen that mounts.
  return useQuery({
    queryKey: queryKeys.themes,
    queryFn: () => core.listThemes(),
    staleTime: Infinity,
    retryOnMount: false,
  });
}

/** Creates (no `id`) or replaces a theme. Errors are the editor's to show (name taken, save
 * failed), so nothing is toasted here. */
export function useSaveTheme() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, theme }: { id?: string; theme: ThemeInput }) =>
      id ? core.updateTheme(id, theme) : core.createTheme(theme),
    // In the cache at once, so the theme can be applied before the list is read again.
    onSuccess: (saved) => {
      upsertTheme(queryClient, saved);
      return queryClient.invalidateQueries({ queryKey: queryKeys.themes });
    },
  });
}

/** Deleting the active theme also moves the preferences to the first theme left. */
export function useDeleteTheme() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => core.deleteTheme(id),
    onSuccess: (_record, id) => {
      // As the core did, before the list changes, so the window never shows a missing theme.
      const fallback = availableThemes(queryClient.getQueryData<ThemeLibrary>(queryKeys.themes)).find(
        (other) => other !== id,
      );
      queryClient.setQueryData<Settings>(queryKeys.settings, (settings) =>
        settings?.theme === id && fallback ? { ...settings, theme: fallback } : settings,
      );
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.themes }),
        queryClient.invalidateQueries({ queryKey: queryKeys.settings }),
      ]);
    },
    onError: notifyError,
  });
}

/** « Annuler » after a deletion: the stored record back, id and dates kept. */
export function useRestoreTheme() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (theme: CustomTheme) => core.restoreTheme(theme),
    onSuccess: (restored) => {
      upsertTheme(queryClient, restored);
      return queryClient.invalidateQueries({ queryKey: queryKeys.themes });
    },
    onError: notifyError,
  });
}

/** A built-in theme as shipped: listed again, its edits dropped. */
export function useResetBuiltinTheme() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => core.resetBuiltinTheme(id),
    onSuccess: (_nothing, id) => {
      queryClient.setQueryData<ThemeLibrary>(queryKeys.themes, (library) =>
        library
          ? {
              themes: library.themes.filter((t) => t.id !== id),
              removedBuiltins: library.removedBuiltins.filter((r) => r !== id),
            }
          : library,
      );
      return queryClient.invalidateQueries({ queryKey: queryKeys.themes });
    },
    onError: notifyError,
  });
}

/** Is a newer version published? Asked once per launch when `enabled`; an error reads as « no ». */
export function useAvailableUpdate(enabled: boolean) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.update,
    queryFn: () => core.checkUpdate(),
    enabled,
    staleTime: Infinity,
    retry: false,
  });
}

/** « Rechercher une mise à jour »: asks again, now. */
export function useCheckUpdate() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => core.checkUpdate(),
    onSuccess: (update) => queryClient.setQueryData(queryKeys.update, update),
    onError: notifyError,
  });
}

/** Downloads, verifies and runs the new installer; ygo then restarts. */
export function useInstallUpdate() {
  const core = useCore();
  return useMutation({ mutationFn: () => core.installUpdate(), onError: notifyError });
}

export function useOpenDataDir() {
  const core = useCore();
  return useMutation({ mutationFn: () => core.openDataDir(), onError: notifyError });
}

// ── automatic backup ────────────────────────────────────────────────────────────────────────

/** The core backs up on its own thread: the status is read again while the screen is open. */
export function useBackupStatus() {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.backup,
    queryFn: () => core.getBackupStatus(),
    refetchInterval: 30_000,
  });
}

/** Chooses the backup folder (`null`: off). Choosing one writes a first backup at once; its
 * failure is the screen's to show, from the status. */
// ── scan folder ─────────────────────────────────────────────────────────────────────────────

/**
 * « Photos à valider »: the scan folder and its photos waiting, kept current by the core's
 * `scanInboxUpdated` events (a photo appeared or was read).
 */
export function useScanInbox() {
  const core = useCore();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: queryKeys.scanInbox, queryFn: () => core.getScanInbox() });
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void core
      .onScanInboxUpdated(() => void queryClient.invalidateQueries({ queryKey: queryKeys.scanInbox }))
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [core, queryClient]);
  return query;
}

/** Chooses the scan folder (`null`: stop watching). */
export function useSetScanDir() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dir: string | null) => core.updateSettings({ scanDir: dir }),
    onSuccess: (settings) => queryClient.setQueryData(queryKeys.settings, settings),
    onError: notifyError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.scanInbox }),
  });
}

/** Takes a photo out of « Photos à valider » (added, or dismissed). */
export function useSettleScanPhoto() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => core.settleScanPhoto(name),
    onError: notifyError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.scanInbox }),
  });
}

/** Reads a photo of the queue again. */
export function useRetryScanPhoto() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => core.retryScanPhoto(name),
    onError: notifyError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.scanInbox }),
  });
}

export function useSetBackupDir() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (dir: string | null) => {
      const settings = await core.updateSettings({ backupDir: dir });
      queryClient.setQueryData(queryKeys.settings, settings);
      return dir ? core.backupNow() : core.getBackupStatus();
    },
    onSuccess: (status) => queryClient.setQueryData(queryKeys.backup, status),
    onError: notifyError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.backup }),
  });
}

export function useBackupNow() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => core.backupNow(),
    onSuccess: (status) => queryClient.setQueryData(queryKeys.backup, status),
    onError: notifyError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.backup }),
  });
}

// ── settings file ───────────────────────────────────────────────────────────────────────────

/** Writes the preferences, themes and saved filters to a JSON file. */
export function useExportSettings() {
  const core = useCore();
  return useMutation({ mutationFn: (path: string) => core.exportSettings(path), onError: notifyError });
}

/** Replaces the preferences, themes and saved filters with a file's: everything they show is read
 * again; the language, theme and mode apply at once from the new settings. */
export function useImportSettings(options?: Silent) {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (path: string) => core.importSettings(path),
    onSuccess: (outcome) => {
      queryClient.setQueryData(queryKeys.settings, outcome.settings);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.themes }),
        queryClient.invalidateQueries({ queryKey: ["saved-filters"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.backup }),
      ]);
    },
    onError: options?.silent ? undefined : notifyError,
  });
}

/**
 * « Restaurer les corrections »: printings and product rarities merged from `ygo-corrections.json`.
 * The Database's printings, the prices and the collection's values may all change.
 */
export function useImportCorrections(options?: Silent) {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (path: string) => core.importCorrections(path),
    onSuccess: () => invalidateReferenceData(queryClient),
    onError: options?.silent ? undefined : notifyError,
  });
}

/** After a correction of the Database's printings or a product's rarity. */
function invalidateReferenceData(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["database"] }),
    queryClient.invalidateQueries({ queryKey: ["prices"] }),
    queryClient.invalidateQueries({ queryKey: ["collection"] }),
    queryClient.invalidateQueries({ queryKey: ["wants"] }),
    queryClient.invalidateQueries({ queryKey: queryKeys.backup }),
  ]);
}

// ── collection ──────────────────────────────────────────────────────────────────────────────

export function useCollectionSummary() {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.summary, queryFn: () => core.getCollectionSummary() });
}

export function useCollectionSearch(query: CollectionQuery) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.collection(query),
    queryFn: () => core.searchCollection(query),
    placeholderData: keepPreviousData,
  });
}

/** The estimated value of what a search matches, at each kept price import (D15). */
export function useValueHistory(q: string | null, filters: CollectionFilters, enabled = true) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.valueHistory(q, filters),
    queryFn: () => core.getCollectionValueHistory(q, filters),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Each set the matching copies hold a card of, with its completion (D16). */
export function useSetCompletion(q: string | null, filters: CollectionFilters, enabled = true) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.setCompletion(q, filters),
    queryFn: () => core.getSetCompletion(q, filters),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** How the matching copies divide up by rarity, language, condition, set and archetype (D18). */
export function useCollectionBreakdown(q: string | null, filters: CollectionFilters, enabled = true) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.breakdown(q, filters),
    queryFn: () => core.getCollectionBreakdown(q, filters),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useCollectionArchetypes() {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.collectionArchetypes,
    queryFn: () => core.listCollectionArchetypes(),
  });
}

export function useCollectionSets() {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.collectionSets, queryFn: () => core.listCollectionSets() });
}

export function useOwnership(passcodes: number[], enabled = true) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.ownership(passcodes),
    queryFn: () => core.getOwnership(passcodes),
    enabled: enabled && passcodes.length > 0,
  });
}

function useCollectionMutation<A, R>(
  run: (args: A) => Promise<R>,
  { silent = false, announce }: Silent & { announce?: (result: R) => void } = {},
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => {
      announce?.(result);
      return invalidateCollection(queryClient);
    },
    onError: silent ? undefined : notifyError,
  });
}

export function useAddCard(options?: Silent) {
  const core = useCore();
  return useCollectionMutation((card: UpsertCard) => core.addCard(card), options);
}

export function useUpdateCard(options?: Silent) {
  const core = useCore();
  return useCollectionMutation(
    ({ id, version, card }: { id: string; version: number; card: UpsertCard }) =>
      core.updateCard(id, version, card),
    options,
  );
}

export function useBulkUpdate(options?: Silent) {
  const core = useCore();
  return useCollectionMutation((update: BulkUpdate) => core.bulkUpdateCards(update), options);
}

export function useDeleteCard() {
  const core = useCore();
  return useCollectionMutation((id: string) => core.deleteCard(id));
}

export function useDeleteCards() {
  const core = useCore();
  return useCollectionMutation((ids: string[]) => core.deleteCards(ids));
}

export function useImportCsv(options?: Silent) {
  const core = useCore();
  return useCollectionMutation(
    ({ path, mode }: { path: string; mode: ImportMode }) => core.importCollectionCsv(path, mode),
    options,
  );
}

export function useExportCsv() {
  const core = useCore();
  return useMutation({ mutationFn: (path: string) => core.exportCollectionCsv(path), onError: notifyError });
}

// ── saved filters ───────────────────────────────────────────────────────────────────────────

export function useSavedFilters(scope: FilterScope) {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.savedFilters(scope), queryFn: () => core.listSavedFilters(scope) });
}

export function useSaveFilter() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (filter: SaveFilter) => core.saveFilter(filter),
    onSuccess: (saved) => queryClient.invalidateQueries({ queryKey: queryKeys.savedFilters(saved.scope) }),
    onError: notifyError,
  });
}

export function useDeleteSavedFilter() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => core.deleteSavedFilter(id),
    onSuccess: (deleted) =>
      queryClient.invalidateQueries({ queryKey: queryKeys.savedFilters(deleted.scope) }),
    onError: notifyError,
  });
}

// ── history ─────────────────────────────────────────────────────────────────────────────────

export function useHistory() {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.history, queryFn: () => core.getHistory(100) });
}

export function useUndo() {
  const core = useCore();
  // Every undo says so, whatever started it: shortcut, button or a toast's « Annuler ».
  return useCollectionMutation(() => core.undo(), { announce: () => notifySuccess(i18n.t("toasts.undone")) });
}

export function useRedo() {
  const core = useCore();
  return useCollectionMutation(() => core.redo(), { announce: () => notifySuccess(i18n.t("toasts.redone")) });
}

export function useRewind() {
  const core = useCore();
  return useCollectionMutation((changeId: string) => core.rewindTo(changeId));
}

export function useRevert() {
  const core = useCore();
  return useCollectionMutation((changeId: string) => core.revertChange(changeId));
}

// ── Database ───────────────────────────────────────────────────────────────────────────────

export function useDatabaseSearch(query: DatabaseQuery, enabled = true) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.database(query),
    queryFn: () => core.searchDatabase(query),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useAutocomplete(q: string, lang: CardLanguage) {
  const core = useCore();
  const text = q.trim();
  return useQuery({
    queryKey: queryKeys.autocomplete(text, lang),
    queryFn: () => core.autocompleteCards(text, lang, 20),
    enabled: text.length >= 2,
    placeholderData: keepPreviousData,
  });
}

export function useCard(passcode: number | null, lang: CardLanguage) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.card(passcode ?? 0, lang),
    queryFn: () => core.getCard(passcode ?? 0, lang),
    enabled: passcode != null,
  });
}

/**
 * The user's corrections to a card's printings (upstream missing or inventing one): kept across
 * Database imports. Sets, completion and prices read the corrected list.
 */
export function useCorrectPrinting(action: "add" | "remove", options?: Silent) {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (printing: PrintingInput) =>
      action === "add" ? core.addPrinting(printing) : core.removePrinting(printing),
    onError: options?.silent ? undefined : notifyError,
    onSettled: () => invalidateReferenceData(queryClient),
  });
}

export function useDatabaseStatus() {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.databaseStatus, queryFn: () => core.getDatabaseStatus() });
}

export function useSets() {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.sets, queryFn: () => core.listSets(), staleTime: 5 * 60_000 });
}

export function useDatabaseArchetypes() {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.databaseArchetypes,
    queryFn: () => core.listDatabaseArchetypes(),
    staleTime: 5 * 60_000,
  });
}

export function useCardPrices(passcode: number | null) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.cardPrices(passcode ?? 0),
    queryFn: () => core.getCardPrices(passcode ?? 0),
    enabled: passcode != null,
  });
}

/** The collection's printings that moved by at least the alert threshold at the last price update. */
export function usePriceMoves(lang: CardLanguage, enabled = true) {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.priceMoves(lang), queryFn: () => core.getPriceMoves(lang), enabled });
}

/**
 * The user's rarity for a Cardmarket product: its prices, the collection's values and the card's
 * printings (which follow the rarity) change.
 */
export function useChoosePriceRarity() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ idProduct, rarity }: { idProduct: number; rarity: DatabaseRarity | null }) =>
      core.choosePriceRarity(idProduct, rarity),
    onError: notifyError,
    onSettled: () => invalidateReferenceData(queryClient),
  });
}

/** A Cardmarket product that is not the card, removed from its prices, or given back. */
export function useRemovePriceProduct(action: "remove" | "restore") {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (idProduct: number) =>
      action === "remove" ? core.removePriceProduct(idProduct) : core.restorePriceProduct(idProduct),
    onError: notifyError,
    onSettled: () => invalidateReferenceData(queryClient),
  });
}

// ── imports ─────────────────────────────────────────────────────────────────────────────────

/**
 * The last imports, kept current by the core's `importJobUpdated` events: the Data tab and the
 * sidebar's progress pill read the same cache. When a job settles, what it changed is refetched.
 */
export function useImportJobs() {
  const core = useCore();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: queryKeys.importJobs, queryFn: () => core.listImportJobs(null) });

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void core
      .onImportJobUpdated((job) => {
        const previous = queryClient.getQueryData<ImportJob[]>(queryKeys.importJobs) ?? [];
        const before = previous.find((j) => j.id === job.id);
        queryClient.setQueryData<ImportJob[]>(queryKeys.importJobs, [
          job,
          ...previous.filter((j) => j.id !== job.id),
        ]);
        if (before?.status !== job.status && !["PENDING", "RUNNING"].includes(job.status)) {
          void queryClient.invalidateQueries({ queryKey: ["database"] });
          void queryClient.invalidateQueries({ queryKey: ["prices"] });
          void queryClient.invalidateQueries({ queryKey: ["collection"] });
          void queryClient.invalidateQueries({ queryKey: ["decks"] });
          void queryClient.invalidateQueries({ queryKey: ["wants"] });
        }
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [core, queryClient]);

  return query;
}

export const isRunning = (job: ImportJob) => job.status === "PENDING" || job.status === "RUNNING";

export function useStartDatabaseImport(options?: Silent) {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: DatabaseImportRequest) => core.startDatabaseImport(request),
    onSuccess: (job) =>
      queryClient.setQueryData<ImportJob[]>(queryKeys.importJobs, (jobs = []) => [
        job,
        ...jobs.filter((j) => j.id !== job.id),
      ]),
    onError: options?.silent ? undefined : notifyError,
  });
}

export function useCancelImport() {
  const core = useCore();
  return useMutation({ mutationFn: (jobId: string) => core.cancelImport(jobId), onError: notifyError });
}

export function useImportPrices(options?: Silent) {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: PriceImportRequest) => core.importPrices(request),
    onSuccess: (job) =>
      queryClient.setQueryData<ImportJob[]>(queryKeys.importJobs, (jobs = []) => [
        job,
        ...jobs.filter((j) => j.id !== job.id),
      ]),
    onError: options?.silent ? undefined : notifyError,
  });
}

/** Cardmarket's three files, downloaded by the core and imported (D17). */
export function useDownloadPrices() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => core.downloadPrices(),
    onSuccess: (job) =>
      queryClient.setQueryData<ImportJob[]>(queryKeys.importJobs, (jobs = []) => [
        job,
        ...jobs.filter((j) => j.id !== job.id),
      ]),
    onError: notifyError,
  });
}

/** Reads the card on a photo chosen in the dialog (errors shown by the card form). */
export function useRecognizeCardPhoto() {
  const core = useCore();
  return useMutation({
    mutationFn: ({ path, lang }: { path: string; lang: CardLanguage }) => core.recognizeCardPhoto(path, lang),
  });
}

export function useInspectPriceFile() {
  const core = useCore();
  return useMutation({ mutationFn: (path: string) => core.inspectPriceFile(path) });
}

// ── decks ───────────────────────────────────────────────────────────────────────────────────

export function useDecks() {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.decks, queryFn: () => core.listDecks() });
}

/** A saved deck. Not refetched behind the editor's back: the editor holds the working copy. */
export function useDeck(id: string | null) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.deck(id ?? ""),
    queryFn: () => core.getDeck(id ?? ""),
    enabled: id != null,
    staleTime: Infinity,
    retry: false,
  });
}

/**
 * The cards of a deck as the builder shows them (name, frame, banlist, Genesys points, copies
 * owned, cheapest trend). Passcodes are sorted so that reordering a deck asks nothing new.
 */
export function useDeckCards(passcodes: number[], lang: CardLanguage) {
  const core = useCore();
  const distinct = [...new Set(passcodes)].sort((a, b) => a - b);
  return useQuery({
    queryKey: queryKeys.deckCards(distinct, lang),
    queryFn: () => core.getDeckCards(distinct, lang),
    placeholderData: keepPreviousData,
  });
}

function useDeckMutation<A>(run: (args: A) => Promise<Deck>, options: Silent = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (deck) => {
      queryClient.setQueryData(queryKeys.deck(deck.id), deck);
      return queryClient.invalidateQueries({ queryKey: queryKeys.decks });
    },
    onError: options.silent ? undefined : notifyError,
  });
}

export function useCreateDeck(options?: Silent) {
  const core = useCore();
  return useDeckMutation((deck: DeckInput) => core.createDeck(deck), options);
}

export function useSaveDeck(options?: Silent) {
  const core = useCore();
  return useDeckMutation(
    ({ id, deck }: { id: string; deck: DeckInput }) => core.updateDeck(id, deck),
    options,
  );
}

export function useDuplicateDeck(options?: Silent) {
  const core = useCore();
  return useDeckMutation(
    ({ id, name }: { id: string; name: string }) => core.duplicateDeck(id, name),
    options,
  );
}

export function useDeleteDeck() {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => core.deleteDeck(id),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.deck(id) });
      return queryClient.invalidateQueries({ queryKey: queryKeys.decks });
    },
    onError: notifyError,
  });
}

/** Reads a saved deck once (to export, rename or restore it outside the editor). */
export function useFetchDeck() {
  const core = useCore();
  const queryClient = useQueryClient();
  return (id: string) =>
    queryClient.fetchQuery({ queryKey: queryKeys.deck(id), queryFn: () => core.getDeck(id) });
}

/** Reads the cards of a deck once, for exports made outside the editor. */
export function useFetchDeckCards() {
  const core = useCore();
  const queryClient = useQueryClient();
  return (passcodes: number[], lang: CardLanguage) => {
    const distinct = [...new Set(passcodes)].sort((a, b) => a - b);
    return queryClient.fetchQuery({
      queryKey: queryKeys.deckCards(distinct, lang),
      queryFn: () => core.getDeckCards(distinct, lang),
    });
  };
}

/** Reads a deck file chosen in the dialog (errors shown by the import dialog). */
export function useReadDeckFile() {
  const core = useCore();
  return useMutation({ mutationFn: (path: string) => core.readDeckFile(path) });
}

export function useWriteDeckFile() {
  const core = useCore();
  return useMutation({
    mutationFn: ({ path, text }: { path: string; text: string }) => core.writeDeckFile(path, text),
    onError: notifyError,
  });
}

/**
 * Fills Konami's tournament deck sheet and writes the PDF (downloaded the first time). Silent:
 * the export dialog words what does not fit the sheet next to the fields.
 */
export function useWriteDeckSheet() {
  const core = useCore();
  return useMutation({
    mutationFn: ({ sheet, path }: { sheet: DeckSheetInput; path: string }) =>
      core.writeDeckSheet(sheet, path),
  });
}

/**
 * Finds the passcode behind each card name of a text list: an exact name in the card language,
 * then in English, then the best match of a search. `null`: not found.
 */
export function useResolveNames() {
  const core = useCore();
  const queryClient = useQueryClient();
  return async (names: string[], lang: CardLanguage): Promise<Map<string, DeckCardInfo | null>> => {
    const found = new Map<string, DeckCardInfo | null>();
    const search = (q: string, language: CardLanguage) => {
      const query: DatabaseQuery = { q, lang: language, page: 0, pageSize: 1, sort: [], filters: {} };
      return queryClient.fetchQuery({
        queryKey: queryKeys.database(query),
        queryFn: () => core.searchDatabase(query),
      });
    };
    for (const name of [...new Set(names)]) {
      const quoted = `"${name.replace(/"/g, "")}"`;
      let item = (await search(quoted, lang)).items[0];
      if (!item && lang !== "en") item = (await search(quoted, "en")).items[0];
      if (!item) item = (await search(name, lang)).items[0];
      found.set(
        name,
        item ? { card: item.card, owned: item.owned, priceCents: item.price?.trendCents ?? null } : null,
      );
    }
    return found;
  };
}

// ── wishlist ────────────────────────────────────────────────────────────────────────────────

export function useWants(lang: CardLanguage) {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.wants(lang), queryFn: () => core.listWants(lang) });
}

function useWantMutation<A, R>(run: (args: A) => Promise<R>, options: Silent = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["wants"] }),
    onError: options.silent ? undefined : notifyError,
  });
}

/** Adds wants; a target already wanted is merged (`merged` counts them). */
export function useAddWants(options?: Silent) {
  const core = useCore();
  return useWantMutation((wants: WantInput[]) => core.addWants(wants), options);
}

export function useUpdateWant(options?: Silent) {
  const core = useCore();
  return useWantMutation(
    ({ id, want }: { id: string; want: WantInput }) => core.updateWant(id, want),
    options,
  );
}

/** Changes several wants, one after the other, the list refreshed once at the end. */
export function useUpdateWants() {
  const core = useCore();
  return useWantMutation(async (changes: { id: string; want: WantInput }[]) => {
    for (const { id, want } of changes) await core.updateWant(id, want);
    return changes.length;
  });
}

/** Deletes wants; resolves to what was deleted, for « Annuler ». */
export function useDeleteWants() {
  const core = useCore();
  return useWantMutation((ids: string[]) => core.deleteWants(ids));
}

/** What a completed price update brought: wants newly under their maximum, the collection's moves. */
export type PriceAlert = { newlyBelow: number; moves: PriceMoves | null };

/**
 * Once in the window: when a price update completes, the wants it brought below their maximum
 * and the collection's printings that moved by at least the alert threshold, together, for the
 * shell to announce in one toast. Nothing when neither has anything to say.
 */
export function usePriceAlerts(lang: CardLanguage, announce: (alert: PriceAlert) => void) {
  const core = useCore();
  const queryClient = useQueryClient();
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    const settled = new Set<string>();
    void core
      .onImportJobUpdated((job) => {
        if (job.kind !== "PRICES" || job.status !== "COMPLETED" || settled.has(job.id)) return;
        settled.add(job.id);
        // Either read may fail on its own: the other is still announced.
        void Promise.allSettled([
          queryClient.fetchQuery({
            queryKey: queryKeys.wants(lang),
            queryFn: () => core.listWants(lang),
            staleTime: 0,
          }),
          queryClient.fetchQuery({
            queryKey: queryKeys.priceMoves(lang),
            queryFn: () => core.getPriceMoves(lang),
            staleTime: 0,
          }),
        ]).then(([wants, moves]) => {
          const newlyBelow =
            wants.status === "fulfilled" ? wants.value.filter((w) => w.newlyBelow).length : 0;
          const moved = moves.status === "fulfilled" && moves.value.moves.length > 0 ? moves.value : null;
          if (active && (newlyBelow > 0 || moved)) announce({ newlyBelow, moves: moved });
        });
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [core, queryClient, lang, announce]);
}

/**
 * Once in the window: when an import of the Database ends having made decks illegal (a card
 * forbidden or limited below the copies a deck plays), the decks, for the shell to announce.
 */
export function useDeckBanlistAlerts(announce: (decks: AffectedDeck[]) => void) {
  const core = useCore();
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    const settled = new Set<string>();
    void core
      .onImportJobUpdated((job) => {
        if (job.kind !== "DATABASE" || isRunning(job) || settled.has(job.id)) return;
        settled.add(job.id);
        if (job.affectedDecks.length > 0) announce(job.affectedDecks);
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [core, announce]);
}
