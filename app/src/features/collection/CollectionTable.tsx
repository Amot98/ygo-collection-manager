import { ArrowDown, ArrowUp, ExternalLink } from "lucide-react";
import type { KeyboardEvent, MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { CollectionRow_Serialize as CollectionRow } from "@/bindings";
import { CardThumb } from "@/components/domain/CardThumb";
import { PrintingDetails } from "@/components/domain/chips";
import { Checkbox } from "@/components/ui/checkbox";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { useStoredWidths } from "@/lib/storedWidths";
import { cardmarketUrl } from "@/domain/vocabulary";
import { openExternal } from "@/lib/external";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { CollectionSortKey } from "@/features/collection/search";

type Field = CollectionSortKey["field"];

/**
 * The columns the user can widen or narrow (defaults below). The card column
 * takes what is left, never less than `CARD_MIN`; selection and link keep their fixed width.
 */
type Column = "printing" | "details" | "quantity" | "price" | "comment" | "modified";
const COLUMN_DEFAULT: Record<Column, number> = {
  printing: 104,
  details: 236,
  quantity: 56,
  price: 116,
  comment: 140,
  modified: 112,
};
const COLUMN_LIMITS: Record<Column, { min: number; max: number }> = {
  printing: { min: 72, max: 320 },
  details: { min: 120, max: 480 },
  quantity: { min: 48, max: 160 },
  price: { min: 80, max: 240 },
  comment: { min: 64, max: 640 },
  modified: { min: 72, max: 240 },
};
const FIXED = 44 + 40;
const CARD_MIN = 220;

export type RowActions = {
  open: (row: CollectionRow) => void;
  searchName: (name: string) => void;
  filterSet: (set: string) => void;
  filterArchetype: (archetype: string) => void;
};

/**
 * The collection table: a semantic table, sortable headers showing direction and
 * rank, a selection column, and rows that open the edit form. Links and the checkbox inside a
 * row stop the click from reaching it.
 */
export function CollectionTable({
  rows,
  sort,
  onSort,
  selected,
  onSelect,
  onSelectPage,
  actions,
}: {
  rows: CollectionRow[];
  sort: CollectionSortKey[];
  onSort: (field: Field, append: boolean) => void;
  selected: ReadonlySet<string>;
  onSelect: (row: CollectionRow, checked: boolean) => void;
  onSelectPage: (checked: boolean) => void;
  actions: RowActions;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const pageSelected = rows.filter((r) => selected.has(r.id)).length;
  const allState = pageSelected === 0 ? false : pageSelected === rows.length ? true : "indeterminate";
  const { widths, setWidth, reset } = useStoredWidths(
    "ygo.collection.columns",
    COLUMN_DEFAULT,
    COLUMN_LIMITS,
  );
  const minWidth = FIXED + CARD_MIN + Object.values<number>(widths).reduce((a, b) => a + b, 0);
  const width = (column: Column) => ({ width: widths[column] });

  const header = (label: string, field?: Field, align: "left" | "right" = "left", column?: Column) => {
    const index = field ? sort.findIndex((k) => k.field === field) : -1;
    const key = sort[index];
    return (
      <th
        scope="col"
        aria-sort={key ? (key.direction === "asc" ? "ascending" : "descending") : undefined}
        className={cn(
          "relative px-3 py-2 text-caption font-semibold text-fg-secondary",
          align === "right" ? "text-right" : "text-left",
        )}
      >
        {column && (
          <ResizeHandle
            label={t("layout.resizeColumn", { column: label })}
            value={widths[column]}
            min={COLUMN_LIMITS[column].min}
            max={COLUMN_LIMITS[column].max}
            onResize={(value) => setWidth(column, value)}
            onReset={() => reset(column)}
          />
        )}
        {field ? (
          <button
            type="button"
            onClick={(e) => onSort(field, e.shiftKey)}
            aria-label={t("table.sortBy", { column: label })}
            className={cn("inline-flex items-center gap-1 rounded-xs hover:text-fg", key && "text-fg")}
          >
            {label}
            {key &&
              (key.direction === "asc" ? (
                <ArrowUp aria-hidden className="size-3.5" />
              ) : (
                <ArrowDown aria-hidden className="size-3.5" />
              ))}
            {key && sort.length > 1 && (
              <span
                className="text-overline tabular-nums"
                aria-label={t("table.sortRank", { rank: index + 1 })}
              >
                {index + 1}
              </span>
            )}
          </button>
        ) : (
          label
        )}
      </th>
    );
  };

  const stop = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();

  return (
    <div className="overflow-x-auto rounded-md border border-border bg-paper">
      <table
        className="w-full table-fixed border-collapse"
        style={{ minWidth }} /* style-check: allow — the sum of the widths the user dragged */
      >
        <colgroup>
          <col className="w-col-check" />
          <col />
          <col style={width("printing")} /* style-check: allow — dragged width */ />
          <col style={width("details")} /* style-check: allow — dragged width */ />
          <col style={width("quantity")} /* style-check: allow — dragged width */ />
          <col style={width("price")} /* style-check: allow — dragged width */ />
          <col style={width("comment")} /* style-check: allow — dragged width */ />
          <col style={width("modified")} /* style-check: allow — dragged width */ />
          <col className="w-col-action" />
        </colgroup>
        <thead className="border-b border-border">
          <tr>
            <th scope="col" className="px-3 py-2">
              <Checkbox
                aria-label={t("table.selectAll")}
                checked={allState}
                onCheckedChange={(checked) => onSelectPage(checked === true)}
              />
            </th>
            {header(t("table.card"), "NAME")}
            {header(t("table.printing"), "SET", "left", "printing")}
            {header(t("table.details"), "RARITY", "left", "details")}
            {header(t("table.quantity"), "QUANTITY", "right", "quantity")}
            {header(t("table.price"), "PRICE", "right", "price")}
            {header(t("table.comment"), undefined, "left", "comment")}
            {header(t("table.modified"), "UPDATED", "left", "modified")}
            <th scope="col" className="px-3 py-2">
              <span className="sr-only">{t("common.cardmarket")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const isSelected = selected.has(row.id);
            return (
              <tr
                key={row.id}
                tabIndex={0}
                aria-selected={isSelected}
                onClick={() => actions.open(row)}
                onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && actions.open(row)}
                className={cn(
                  "h-row cursor-pointer border-b border-border last:border-b-0 hover:bg-surface-hover",
                  isSelected && "bg-primary/12 hover:bg-primary/15",
                )}
              >
                <td className="px-3" onClick={stop}>
                  <Checkbox
                    aria-label={t("table.selectRow", { name: row.name })}
                    checked={isSelected}
                    onCheckedChange={(checked) => onSelect(row, checked === true)}
                  />
                </td>
                <td className="px-3 py-1.5">
                  <div className="flex items-center gap-3">
                    <CardThumb passcode={row.passcode} name={row.name} frame={null} zoom />
                    <div className="flex min-w-0 flex-col">
                      <button
                        type="button"
                        onClick={(e) => (stop(e), actions.searchName(row.name))}
                        className="truncate text-left text-body-strong hover:underline"
                        aria-label={t("table.searchName", { name: row.name })}
                      >
                        {row.name}
                      </button>
                      {row.archetype && (
                        <button
                          type="button"
                          onClick={(e) => (stop(e), actions.filterArchetype(row.archetype ?? ""))}
                          className="truncate text-left text-caption text-primary-text hover:underline"
                          aria-label={t("table.filterBy", { value: row.archetype })}
                        >
                          {row.archetype}
                        </button>
                      )}
                    </div>
                  </div>
                </td>
                <td className="px-3">
                  <button
                    type="button"
                    onClick={(e) => (stop(e), actions.filterSet(row.set))}
                    className="max-w-full truncate font-mono text-code hover:underline"
                    aria-label={t("table.filterBy", { value: row.set })}
                  >
                    {row.set}
                  </button>
                </td>
                <td className="px-3">
                  <PrintingDetails
                    rarity={row.rarity}
                    language={row.language}
                    condition={row.condition}
                    firstEdition={row.firstEdition}
                  />
                </td>
                <td className="px-3 text-right text-body-strong tabular-nums">×{row.quantity}</td>
                <td className="px-3 text-right">
                  <div className="flex flex-col items-end whitespace-nowrap">
                    <span className="text-body-strong tabular-nums">{format.money(row.priceCents)}</span>
                    {row.quantity > 1 && (
                      <span className="text-caption text-fg-secondary tabular-nums">
                        {t("common.total", { value: format.money(row.priceCents * row.quantity) })}
                      </span>
                    )}
                    {row.market?.trendCents != null && (
                      <span className="text-caption text-accent-text tabular-nums">
                        {t("table.market", { price: format.money(row.market.trendCents) })}
                      </span>
                    )}
                  </div>
                </td>
                <td className="truncate px-3 text-body text-fg-secondary" title={row.comment ?? undefined}>
                  {row.comment ?? t("common.none")}
                </td>
                <td className="px-3 text-caption text-fg-secondary" title={format.dateTime(row.updatedAt)}>
                  {format.relative(row.updatedAt)}
                </td>
                <td className="px-1">
                  <button
                    type="button"
                    aria-label={t("common.viewOnCardmarket", { name: row.name })}
                    onClick={(e) => (stop(e), openExternal(cardmarketUrl(row.name)))}
                    className="rounded-sm p-1.5 text-fg-secondary hover:bg-surface-hover hover:text-fg"
                  >
                    <ExternalLink aria-hidden className="size-4" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The same rows as cards: artwork, quantity, selection, name, code, price, chips. */
export function CollectionGallery({
  rows,
  selected,
  onSelect,
  actions,
}: {
  rows: CollectionRow[];
  selected: ReadonlySet<string>;
  onSelect: (row: CollectionRow, checked: boolean) => void;
  actions: RowActions;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  return (
    <ul className="grid grid-cols-gallery gap-4">
      {rows.map((row) => {
        const isSelected = selected.has(row.id);
        return (
          <li key={row.id}>
            <article
              className={cn(
                "flex h-full flex-col gap-2 rounded-md border bg-paper p-2 transition-colors hover:bg-surface-hover",
                isSelected ? "border-primary bg-primary/12" : "border-border",
              )}
            >
              <div className="relative">
                <button
                  type="button"
                  onClick={() => actions.open(row)}
                  className="block w-full"
                  aria-label={`${t("common.edit")} ${row.name}`}
                >
                  <CardThumb passcode={row.passcode} name={row.name} frame={null} size="lg" />
                </button>
                <span className="absolute top-2 left-2 rounded-xs bg-surface-elevated p-1">
                  <Checkbox
                    aria-label={t("table.selectRow", { name: row.name })}
                    checked={isSelected}
                    onCheckedChange={(checked) => onSelect(row, checked === true)}
                  />
                </span>
                <span className="absolute top-2 right-2 rounded-xs bg-surface-elevated px-1.5 text-body-strong tabular-nums">
                  ×{row.quantity}
                </span>
              </div>
              <h3 className="truncate text-body-strong" title={row.name}>
                {row.name}
              </h3>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => actions.filterSet(row.set)}
                  className="font-mono text-code hover:underline"
                >
                  {row.set}
                </button>
                <span className="text-body-strong text-accent-text tabular-nums">
                  {format.money(row.market?.trendCents ?? row.priceCents)}
                </span>
              </div>
              <PrintingDetails
                rarity={row.rarity}
                language={row.language}
                condition={row.condition}
                firstEdition={row.firstEdition}
              />
            </article>
          </li>
        );
      })}
    </ul>
  );
}
