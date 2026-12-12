import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  FileUp,
  LayoutGrid,
  Library,
  ChartColumn,
  ListChecks,
  Pencil,
  SearchX,
  ServerCrash,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CollectionRow_Serialize as CollectionRow } from "@/bindings";
import { toCoreError } from "@/api/core";
import {
  useDatabaseStatus,
  useCollectionSearch,
  useCollectionSummary,
  useCollectionBreakdown,
  useSetCompletion,
} from "@/api/queries";
import { EmptyState } from "@/components/feedback/EmptyState";
import { GallerySizeToggle, GallerySkeleton } from "@/components/domain/GalleryTile";
import { useGallerySize, type GallerySize } from "@/components/domain/gallery";
import { ActiveFilterChip } from "@/components/domain/layout";
import { resultsHint } from "@/components/layout/resultsHint";
import { exactNameQuery } from "@/lib/exactName";
import { StatsBand } from "@/components/layout/StatsBand";
import { useUiState } from "@/components/layout/UiState";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { RARITY_CODE } from "@/domain/vocabulary";
import { BulkDeleteDialog, BulkEditDialog } from "@/features/collection/BulkDialogs";
import { CollectionStats } from "@/features/collection/CollectionStats";
import { SetCompletionList } from "@/features/collection/SetCompletion";
import { rowValue } from "@/features/collection/value";
import { useCollectionNavigation } from "@/features/collection/navigation";
import { CollectionGallery } from "@/features/collection/CollectionGallery";
import { CollectionTable, type RowActions } from "@/features/collection/CollectionTable";
import { FirstLaunch } from "@/features/welcome/FirstLaunch";
import { AssistantReading } from "@/features/assistant/Assistant";
import { COLLECTION_EXAMPLES } from "@/features/assistant/examples";
import {
  COLLECTION_FILTER_KEYS,
  PAGE_SIZES,
  activeFilterCount,
  toCollectionQuery,
  withoutFilters,
  type CollectionSearch,
  type CollectionSortKey,
} from "@/features/collection/search";
import { Pagination } from "@/features/results/Pagination";
import { SortMenu } from "@/features/results/SortMenu";
import { sortByColumn } from "@/features/results/sort";
import { useFormat } from "@/lib/format";

const SORT_FIELDS: readonly CollectionSortKey["field"][] = [
  "NAME",
  "SET",
  "ARCHETYPE",
  "RARITY",
  "LANGUAGE",
  "CONDITION",
  "FIRST_EDITION",
  "PRICE",
  "QUANTITY",
  "UPDATED",
];

/** Ma collection. */
export function CollectionPage() {
  const { t } = useTranslation();
  const search = useSearch({ from: "/collection" });
  const go = useCollectionNavigation();
  const navigate = useNavigate();
  const { openCardForm } = useUiState();
  const query = toCollectionQuery(search);
  const results = useCollectionSearch(query);
  const summary = useCollectionSummary();
  const status = useDatabaseStatus();
  const bySet = search.view === "sets";
  const scope = { q: query.q ?? null, ask: query.ask ?? null, filters: query.filters ?? {} };
  const sets = useSetCompletion(scope, bySet);
  const inStats = search.view === "stats";
  const breakdown = useCollectionBreakdown(scope, inStats);
  /** The views that are not a page of rows: no selection, no sort, no pagination. */
  const summarised = bySet || inStats;
  const [selected, setSelected] = useState<Map<string, CollectionRow>>(new Map());
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const [gallerySize, setGallerySize] = useGallerySize();
  const inGallery = search.view === "gallery";

  const filterCount = activeFilterCount(search, COLLECTION_FILTER_KEYS);
  const selectedIds = useMemo(() => new Set(selected.keys()), [selected]);
  const selectedRows = [...selected.values()];

  const actions: RowActions = {
    open: (row) => openCardForm({ mode: "edit", card: row }),
    // The card's exact name, as a phrase, in the Database: where its other printings and prices are.
    showInDatabase: (name) => void navigate({ to: "/database", search: { q: exactNameQuery(name) } }),
    filterSet: (set) => go((s) => ({ ...s, set: [set] })),
    filterArchetype: (archetype) => go((s) => ({ ...s, archetype: [archetype] })),
  };
  const select = (row: CollectionRow, checked: boolean) =>
    setSelected((current) => {
      const next = new Map(current);
      if (checked) next.set(row.id, row);
      else next.delete(row.id);
      return next;
    });
  const selectPage = (checked: boolean) =>
    setSelected((current) => {
      const next = new Map(current);
      for (const row of results.data?.items ?? []) {
        if (checked) next.set(row.id, row);
        else next.delete(row.id);
      }
      return next;
    });

  if (status.data?.cards === 0 && summary.data?.rows === 0) return <FirstLaunch />;

  const total = results.data?.totalCount ?? null;
  const rows = results.data?.items ?? [];
  const isEmptyCollection = summary.data?.rows === 0;

  return (
    <div className="flex flex-col gap-4">
      <StatsBand
        results={total}
        narrowed={filterCount || search.q?.trim() || query.ask ? results.data : null}
        valueScope={scope}
        resultsHint={resultsHint(t, search.q?.trim() || query.ask || undefined, filterCount)}
      />

      {query.ask && (
        <AssistantReading
          ask={query.ask}
          reading={results.data?.reading}
          onAsk={(ask) => go((s) => ({ ...s, ask }))}
          examples={COLLECTION_EXAMPLES}
          elsewhere={{
            label: t("assistant.searchDatabase"),
            open: () => void navigate({ to: "/database", search: { ask: query.ask ?? undefined } }),
          }}
        />
      )}

      {selected.size > 0 && !summarised ? (
        <SelectionBar
          rows={selectedRows}
          pageRows={rows}
          onToggle={selectPage}
          onEdit={() => setDialog("edit")}
          onDelete={() => setDialog("delete")}
          onClear={() => setSelected(new Map())}
        />
      ) : (
        <Toolbar
          search={search}
          total={total}
          sets={bySet ? (sets.data?.length ?? null) : undefined}
          sortable={!summarised}
          gallerySize={inGallery ? gallerySize : undefined}
          onGallerySize={setGallerySize}
        />
      )}

      {results.isPending && (inGallery ? <GallerySkeleton size={gallerySize} /> : <TableSkeleton />)}
      {results.isError && !results.data && (
        <EmptyState
          role="alert"
          tone="error"
          icon={ServerCrash}
          title={t("states.searchFailed")}
          actions={<Button onClick={() => void results.refetch()}>{t("states.retry")}</Button>}
        >
          <p>{t("states.searchFailedBody")}</p>
          <p className="font-mono text-code">
            {t("states.technical", { detail: toCoreError(results.error).code })}
          </p>
        </EmptyState>
      )}

      {results.data && isEmptyCollection && !query.q && !query.ask && filterCount === 0 && (
        <EmptyState
          tone="accent"
          icon={Library}
          title={t("states.emptyCollection")}
          actions={
            <>
              <Button onClick={() => void navigate({ to: "/database" })}>{t("states.browseDatabase")}</Button>
              <Button
                variant="outlined"
                onClick={() => void navigate({ to: "/settings/$tab", params: { tab: "collection" } })}
              >
                <FileUp aria-hidden className="size-4" />
                {t("states.importCsv")}
              </Button>
            </>
          }
        >
          <p>{t("states.emptyCollectionBody")}</p>
          <p className="text-caption">{t("states.seriesTip")}</p>
        </EmptyState>
      )}

      {results.data &&
        rows.length === 0 &&
        !(isEmptyCollection && !query.q && !query.ask && filterCount === 0) && (
          <EmptyState
            icon={SearchX}
            title={t("states.noResult")}
            actions={
              <>
                {filterCount > 0 && (
                  <Button
                    variant="outlined"
                    onClick={() => go((s) => withoutFilters(s, COLLECTION_FILTER_KEYS))}
                  >
                    {t("states.removeFilters")}
                  </Button>
                )}
                {query.q && (
                  <Button variant="outlined" onClick={() => go((s) => ({ ...s, q: undefined }))}>
                    {t("states.clearSearch")}
                  </Button>
                )}
                {query.ask && (
                  <Button variant="outlined" onClick={() => go((s) => ({ ...s, ask: undefined }))}>
                    {t("assistant.clear")}
                  </Button>
                )}
                {(query.q || query.ask) && (
                  <Button
                    onClick={() =>
                      void navigate({
                        to: "/database",
                        search: { q: query.q ?? undefined, ask: query.ask ?? undefined },
                      })
                    }
                  >
                    {t("states.searchDatabase")}
                  </Button>
                )}
              </>
            }
          >
            {query.q && <p>{t("states.noResultQuery", { q: query.q })}</p>}
            {query.ask && <p>{t("states.noResultAsk", { ask: query.ask })}</p>}
            {filterCount > 0 && <p>{t("states.noResultFilters", { count: filterCount })}</p>}
          </EmptyState>
        )}

      {bySet && rows.length > 0 && (
        <SetCompletionList sets={sets.data} filtered={filterCount > 0 || Boolean(query.q || query.ask)} />
      )}

      {inStats && rows.length > 0 && (
        <CollectionStats
          breakdown={breakdown.data}
          filtered={filterCount > 0 || Boolean(query.q || query.ask)}
        />
      )}

      {!summarised &&
        rows.length > 0 &&
        (inGallery ? (
          <CollectionGallery
            rows={rows}
            size={gallerySize}
            selected={selectedIds}
            onSelect={select}
            actions={actions}
          />
        ) : (
          <CollectionTable
            rows={rows}
            sort={search.sort ?? []}
            onSort={(field, append) =>
              go((s) => ({ ...s, sort: sortByColumn(s.sort ?? [], field, append) }), { keepPage: true })
            }
            selected={selectedIds}
            onSelect={select}
            onSelectPage={selectPage}
            actions={actions}
          />
        ))}

      {!summarised && results.data && total != null && total > 0 && (
        <Pagination
          page={query.page}
          pageSize={query.pageSize}
          total={total}
          sizes={PAGE_SIZES}
          onPage={(page) => go((s) => ({ ...s, page }), { keepPage: true })}
          onSize={(size) => go((s) => ({ ...s, size }))}
        />
      )}

      <BulkEditDialog
        rows={selectedRows}
        open={dialog === "edit"}
        onOpenChange={(open) => setDialog(open ? "edit" : null)}
      />
      <BulkDeleteDialog
        rows={selectedRows}
        open={dialog === "delete"}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
        onDeleted={() => setSelected(new Map())}
      />
    </div>
  );
}

/** « N résultats » (« N sets » by set), the active filters as removable chips, sort, view. */
function Toolbar({
  search,
  total,
  sets,
  sortable,
  gallerySize,
  onGallerySize,
}: {
  search: CollectionSearch;
  total: number | null;
  /** In the view by set: how many sets it lists. */
  sets?: number | null;
  /** Whether the view shows rows in an order (not the views by set or in statistics). */
  sortable: boolean;
  /** In the gallery: the tile size, set beside the view switch. */
  gallerySize?: GallerySize;
  onGallerySize: (size: GallerySize) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const go = useCollectionNavigation();
  const chips: { key: string; label: string; value: string; remove: () => void }[] = [];
  const list = (key: keyof CollectionSearch, label: string, render: (v: string) => string = (v) => v) => {
    const values = search[key] as string[] | undefined;
    if (values?.length)
      chips.push({
        key,
        label,
        value: values.map(render).join(", "),
        remove: () => go((s) => ({ ...s, [key]: undefined })),
      });
  };
  list("set", t("filters.set"));
  list("rarity", t("filters.rarity"), (r) => RARITY_CODE[r as keyof typeof RARITY_CODE] ?? r);
  list("language", t("filters.language"));
  list("condition", t("filters.condition"));
  list("archetype", t("filters.archetype"));
  if (search.firstEdition)
    chips.push({
      key: "firstEdition",
      label: t("filters.firstEditionOnly"),
      value: "✓",
      remove: () => go((s) => ({ ...s, firstEdition: undefined })),
    });
  if (search.comment)
    chips.push({
      key: "comment",
      label: t("filters.comment"),
      value: search.comment,
      remove: () => go((s) => ({ ...s, comment: undefined })),
    });
  if (search.minQuantity != null || search.maxQuantity != null)
    chips.push({
      key: "quantity",
      label: t("filters.quantity"),
      value: `${search.minQuantity ?? "…"} – ${search.maxQuantity ?? "…"}`,
      remove: () => go((s) => ({ ...s, minQuantity: undefined, maxQuantity: undefined })),
    });
  if (search.minPrice != null || search.maxPrice != null)
    chips.push({
      key: "price",
      label: t("filters.price"),
      value: `${search.minPrice ?? "…"} – ${search.maxPrice ?? "…"} €`,
      remove: () => go((s) => ({ ...s, minPrice: undefined, maxPrice: undefined })),
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-body-strong tabular-nums">
        {sets !== undefined
          ? sets == null
            ? ""
            : t("toolbar.sets", { count: sets, formatted: format.number(sets) })
          : total == null
            ? ""
            : t("toolbar.results", { count: total, formatted: format.number(total) })}
      </span>
      {chips.map((chip) => (
        <ActiveFilterChip key={chip.key} label={chip.label} value={chip.value} onRemove={chip.remove} />
      ))}
      {chips.length > 0 && (
        <Button variant="text" size="sm" onClick={() => go((s) => withoutFilters(s, COLLECTION_FILTER_KEYS))}>
          {t("common.clearAll")}
        </Button>
      )}
      <div className="ml-auto flex items-center gap-2">
        {gallerySize && <GallerySizeToggle value={gallerySize} onChange={onGallerySize} />}
        {sortable && (
          <SortMenu
            fields={SORT_FIELDS}
            value={search.sort ?? []}
            onChange={(sort) =>
              go((s) => ({ ...s, sort: sort.length ? sort : undefined }), { keepPage: true })
            }
            defaultLabel={search.q ? t("sort.relevance") : t("sort.fields.NAME")}
          />
        )}
        <SegmentedGroup<"table" | "gallery" | "sets" | "stats">
          label={t("toolbar.view")}
          value={search.view ?? "table"}
          onValueChange={(view) =>
            go((s) => ({ ...s, view: view === "table" ? undefined : view }), { keepPage: true })
          }
          options={[
            {
              value: "table",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Table2 aria-hidden className="size-4" />
                  {t("toolbar.table")}
                </span>
              ),
            },
            {
              value: "gallery",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <LayoutGrid aria-hidden className="size-4" />
                  {t("toolbar.gallery")}
                </span>
              ),
            },
            {
              value: "sets",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <ListChecks aria-hidden className="size-4" />
                  {t("toolbar.bySet")}
                </span>
              ),
            },
            {
              value: "stats",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <ChartColumn aria-hidden className="size-4" />
                  {t("toolbar.stats")}
                </span>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}

/** Replaces the toolbar while rows are selected. */
function SelectionBar({
  rows,
  pageRows,
  onToggle,
  onEdit,
  onDelete,
  onClear,
}: {
  rows: CollectionRow[];
  pageRows: CollectionRow[];
  onToggle: (checked: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const onPage = pageRows.filter((r) => rows.some((s) => s.id === r.id)).length;
  const state = onPage === 0 ? false : onPage === pageRows.length ? true : "indeterminate";
  const copies = rows.reduce((sum, r) => sum + r.quantity, 0);
  const value = rows.reduce((sum, r) => sum + rowValue(r), 0);
  return (
    <div
      role="region"
      aria-label={t("selection.summary", { count: rows.length })}
      className="flex flex-wrap items-center gap-3 rounded-md border border-primary bg-primary/15 px-4 py-2"
    >
      <Checkbox
        aria-label={t("selection.toggleAll")}
        checked={state}
        onCheckedChange={(checked) => onToggle(checked === true)}
      />
      <span className="text-body-strong">{t("selection.summary", { count: rows.length })}</span>
      <span className="text-caption text-fg-secondary tabular-nums">
        {t("selection.details", { copies: format.number(copies), value: format.money(value) })}
      </span>
      <div className="ml-auto flex items-center gap-2">
        <Button variant="tonal" onClick={onEdit}>
          <Pencil aria-hidden className="size-4" />
          {t("selection.bulkEdit")}
        </Button>
        <Button variant="danger" onClick={onDelete}>
          <Trash2 aria-hidden className="size-4" />
          {t("selection.delete")}
        </Button>
        <Button variant="text" onClick={onClear} aria-label={t("selection.clear")}>
          <X aria-hidden className="size-4" />
        </Button>
      </div>
    </div>
  );
}

/** Loading rows shaped like the real ones. */
function TableSkeleton() {
  return (
    <div className="flex flex-col gap-0 overflow-hidden rounded-md border border-border bg-paper" aria-busy>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-row items-center gap-4 border-b border-border px-3 last:border-b-0">
          <Skeleton className="size-4" />
          <Skeleton className="h-11 w-7.5" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-5 w-40" />
          <Skeleton className="ml-auto h-4 w-16" />
        </div>
      ))}
    </div>
  );
}
