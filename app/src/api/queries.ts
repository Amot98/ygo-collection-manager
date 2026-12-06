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
  BulkUpdate,
  CardLanguage,
  CatalogueImportRequest,
  CatalogueQuery_Deserialize as CatalogueQuery,
  CollectionQuery_Deserialize as CollectionQuery,
  FilterScope,
  ImportJob_Serialize as ImportJob,
  ImportMode,
  PriceImportRequest,
  SaveFilter,
  SettingsPatch_Deserialize as SettingsPatch,
  UpsertCard_Deserialize as UpsertCard,
} from "@/bindings";
import { useCore } from "@/api/CoreProvider";
import { notifyError, notifySuccess } from "@/api/notify";
import i18n from "@/i18n";

export const queryKeys = {
  appInfo: ["app-info"] as const,
  settings: ["settings"] as const,
  update: ["update"] as const,
  summary: ["collection", "summary"] as const,
  collection: (query: CollectionQuery) => ["collection", "search", query] as const,
  collectionArchetypes: ["collection", "archetypes"] as const,
  collectionSets: ["collection", "sets"] as const,
  ownership: (passcodes: number[]) => ["collection", "ownership", passcodes] as const,
  savedFilters: (scope: FilterScope) => ["saved-filters", scope] as const,
  history: ["collection", "history"] as const,
  catalogue: (query: CatalogueQuery) => ["catalogue", "search", query] as const,
  autocomplete: (q: string, lang: CardLanguage) => ["catalogue", "autocomplete", q, lang] as const,
  card: (passcode: number, lang: CardLanguage) => ["catalogue", "card", passcode, lang] as const,
  catalogueStatus: ["catalogue", "status"] as const,
  sets: ["catalogue", "sets"] as const,
  catalogueArchetypes: ["catalogue", "archetypes"] as const,
  cardPrices: (passcode: number) => ["prices", "card", passcode] as const,
  importJobs: ["imports"] as const,
};

/** After any change to the collection: everything that shows copies, values or history. */
export function invalidateCollection(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["collection"] }),
    // The Database shows ownership and the form shows « possédée ×n ».
    queryClient.invalidateQueries({ queryKey: ["catalogue", "search"] }),
    queryClient.invalidateQueries({ queryKey: ["catalogue", "card"] }),
    queryClient.invalidateQueries({ queryKey: ["catalogue", "autocomplete"] }),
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
    onSuccess: (settings) => queryClient.setQueryData(queryKeys.settings, settings),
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

// ── catalogue ───────────────────────────────────────────────────────────────────────────────

export function useCatalogueSearch(query: CatalogueQuery, enabled = true) {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.catalogue(query),
    queryFn: () => core.searchCatalogue(query),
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

export function useCatalogueStatus() {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.catalogueStatus, queryFn: () => core.getCatalogueStatus() });
}

export function useSets() {
  const core = useCore();
  return useQuery({ queryKey: queryKeys.sets, queryFn: () => core.listSets(), staleTime: 5 * 60_000 });
}

export function useCatalogueArchetypes() {
  const core = useCore();
  return useQuery({
    queryKey: queryKeys.catalogueArchetypes,
    queryFn: () => core.listCatalogueArchetypes(),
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
          void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
          void queryClient.invalidateQueries({ queryKey: ["prices"] });
          void queryClient.invalidateQueries({ queryKey: ["collection"] });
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

export function useStartCatalogueImport(options?: Silent) {
  const core = useCore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: CatalogueImportRequest) => core.startCatalogueImport(request),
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

export function useInspectPriceFile() {
  const core = useCore();
  return useMutation({ mutationFn: (path: string) => core.inspectPriceFile(path) });
}
