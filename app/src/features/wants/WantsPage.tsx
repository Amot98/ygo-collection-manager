import {
  ClipboardCopy,
  Coins,
  ExternalLink,
  Heart,
  Pencil,
  Plus,
  Trash2,
  TrendingDown,
  X,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Want_Serialize as Want, WantInput_Deserialize as WantInput } from "@/bindings";
import { notifyError, notifyFailure, notifySuccess } from "@/api/notify";
import { useAddWants, useDeleteWants, useSettings, useWants } from "@/api/queries";
import { CardThumb } from "@/components/domain/CardThumb";
import { RarityBadge } from "@/components/domain/chips";
import { StatCard } from "@/components/domain/layout";
import { PriceTrend } from "@/components/domain/price";
import { EmptyState } from "@/components/feedback/EmptyState";
import { useUiState } from "@/components/layout/UiState";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { cardmarketProductUrl, cardmarketUrl } from "@/domain/vocabulary";
import { cardmarketWants, exportLosesDetails } from "@/features/wants/cardmarket";
import { WantBulkDeleteDialog, WantBulkEditDialog } from "@/features/wants/WantBulkDialogs";
import { openExternal } from "@/lib/external";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

type Show = "all" | "below";

/** « Liste de souhaits »: what is wanted, at what price, and what the market asks today. */
export function WantsPage() {
  const { t } = useTranslation();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const wants = useWants(lang);
  const { openWantForm } = useUiState();
  const [show, setShow] = useState<Show>("all");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const list = wants.data ?? [];

  const addButton = (
    <Button onClick={() => openWantForm()}>
      <Plus aria-hidden className="size-4" />
      {t("wants.add")}
    </Button>
  );

  if (wants.data?.length === 0) {
    return (
      <EmptyState icon={Heart} title={t("wants.empty.title")} actions={addButton}>
        <p>{t("wants.empty.body")}</p>
      </EmptyState>
    );
  }

  const copy = () =>
    void navigator.clipboard
      .writeText(cardmarketWants(list))
      .then(() =>
        notifySuccess(t("wants.toast.copied"), {
          description: exportLosesDetails(list) ? t("wants.toast.copiedLoses") : t("wants.toast.copiedBody"),
        }),
      )
      .catch(() => notifyFailure(t("errors.INTERNAL")));
  const shown = show === "below" ? list.filter((w) => w.below) : list;
  // Only the wants on screen are acted on: a filter or a deletion elsewhere drops the others.
  const selectedWants = shown.filter((w) => selected.has(w.id));
  const select = (ids: string[], checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const selectAll = (checked: boolean) =>
    select(
      shown.map((w) => w.id),
      checked,
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 font-display text-h1">{t("wants.title")}</h1>
        <Button variant="outlined" onClick={copy} disabled={list.length === 0}>
          <ClipboardCopy aria-hidden className="size-4" />
          {t("wants.copy")}
        </Button>
        {addButton}
      </div>
      {wants.isError && <p className="text-body text-error">{t("wants.loadError")}</p>}
      {wants.isPending ? <Skeleton className="h-24 rounded-md" /> : <WantStats wants={list} />}
      {selectedWants.length > 0 ? (
        <SelectionBar
          wants={selectedWants}
          shown={shown.length}
          onToggle={selectAll}
          onEdit={() => setDialog("edit")}
          onDelete={() => setDialog("delete")}
          onClear={() => setSelected(new Set())}
        />
      ) : (
        <div className="flex items-center gap-3">
          <span className="text-caption font-semibold text-fg-secondary">{t("wants.filter")}</span>
          <SegmentedGroup<Show>
            label={t("wants.filter")}
            size="sm"
            value={show}
            onValueChange={setShow}
            options={[
              { value: "all", label: t("wants.filterAll") },
              { value: "below", label: t("wants.filterBelow") },
            ]}
          />
        </div>
      )}
      {wants.isPending ? (
        <Skeleton className="h-64 rounded-md" />
      ) : shown.length === 0 ? (
        <p className="text-body text-fg-secondary">{t("wants.noneBelow")}</p>
      ) : (
        <WantTable wants={shown} selected={selected} onSelect={select} onSelectAll={selectAll} />
      )}
      <WantBulkEditDialog
        wants={selectedWants}
        open={dialog === "edit"}
        onOpenChange={(open) => setDialog(open ? "edit" : null)}
      />
      <WantBulkDeleteDialog
        wants={selectedWants}
        open={dialog === "delete"}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
        onDeleted={() => setSelected(new Set())}
      />
    </div>
  );
}

function WantStats({ wants }: { wants: Want[] }) {
  const { t } = useTranslation();
  const format = useFormat();
  const copies = wants.reduce((sum, w) => sum + w.quantity, 0);
  const cost = wants.reduce((sum, w) => sum + (w.price ? w.price.trendCents * w.quantity : 0), 0);
  const unpriced = wants.filter((w) => !w.price).length;
  const below = wants.filter((w) => w.below).length;
  const newly = wants.filter((w) => w.newlyBelow).length;
  return (
    <div className="grid grid-cols-3 gap-3">
      <StatCard
        label={t("wants.stats.cards")}
        value={format.number(copies)}
        hint={t("wants.stats.cardsHint", { count: wants.length })}
      />
      <StatCard
        dominant
        icon={<Coins aria-hidden className="size-6" />}
        label={t("wants.stats.cost")}
        value={format.money(cost)}
        hint={
          unpriced > 0 ? t("wants.stats.costHintUnpriced", { count: unpriced }) : t("wants.stats.costHint")
        }
      />
      <StatCard
        icon={<TrendingDown aria-hidden className="size-6" />}
        label={t("wants.stats.below")}
        value={format.number(below)}
        hint={newly > 0 ? t("wants.stats.belowHint", { count: newly }) : t("wants.stats.belowHintNone")}
      />
    </div>
  );
}

/** Replaces the filter while wants are selected. */
function SelectionBar({
  wants,
  shown,
  onToggle,
  onEdit,
  onDelete,
  onClear,
}: {
  wants: Want[];
  shown: number;
  onToggle: (checked: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const state = wants.length === shown ? true : "indeterminate";
  const copies = wants.reduce((sum, w) => sum + w.quantity, 0);
  return (
    <div
      role="region"
      aria-label={t("wants.selection.summary", { count: wants.length })}
      className="flex flex-wrap items-center gap-3 rounded-md border border-primary bg-primary/15 px-4 py-2"
    >
      <Checkbox
        aria-label={t("wants.selection.toggleAll")}
        checked={state}
        onCheckedChange={(checked) => onToggle(checked === true)}
      />
      <span className="text-body-strong">{t("wants.selection.summary", { count: wants.length })}</span>
      <span className="text-caption text-fg-secondary tabular-nums">
        {t("wants.selection.details", { count: copies, copies: format.number(copies) })}
      </span>
      <div className="ml-auto flex items-center gap-2">
        <Button variant="tonal" onClick={onEdit}>
          <Pencil aria-hidden className="size-4" />
          {t("selection.bulkEdit")}
        </Button>
        <Button variant="danger" onClick={onDelete}>
          <Trash2 aria-hidden className="size-4" />
          {t("wants.selection.delete")}
        </Button>
        <Button variant="text" onClick={onClear} aria-label={t("selection.clear")}>
          <X aria-hidden className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function WantTable({
  wants,
  selected,
  onSelect,
  onSelectAll,
}: {
  wants: Want[];
  selected: ReadonlySet<string>;
  onSelect: (ids: string[], checked: boolean) => void;
  onSelectAll: (checked: boolean) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const { openWantForm } = useUiState();
  const remove = useDeleteWants();
  const add = useAddWants();

  const deleteWant = (want: Want) =>
    void remove
      .mutateAsync([want.id])
      .then((removed: WantInput[]) =>
        notifySuccess(t("wants.toast.deleted", { name: want.name }), {
          action: {
            label: t("wants.toast.undo"),
            onClick: () =>
              void add
                .mutateAsync(removed)
                .then(() => notifySuccess(t("wants.toast.restored")))
                .catch(notifyError),
          },
        }),
      )
      .catch(() => undefined);

  const count = wants.filter((w) => selected.has(w.id)).length;
  const allState = count === 0 ? false : count === wants.length ? true : "indeterminate";

  return (
    <div className="overflow-x-auto rounded-md border border-border bg-paper">
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col className="w-col-check" />
          <col />
          <col className="w-56" />
          <col className="w-24" />
          <col className="w-48" />
          <col className="w-40" />
          <col className="w-28" />
        </colgroup>
        <thead className="border-b border-border text-left text-caption text-fg-secondary">
          <tr>
            <th scope="col" className="px-3 py-2">
              <Checkbox
                aria-label={t("wants.table.selectAll")}
                checked={allState}
                onCheckedChange={(checked) => onSelectAll(checked === true)}
              />
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              {t("wants.table.card")}
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              {t("wants.table.target")}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              {t("wants.table.quantity")}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              {t("wants.table.max")}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              {t("wants.table.market")}
            </th>
            <th scope="col" className="px-3 py-2">
              <span className="sr-only">{t("wants.table.actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {wants.map((want) => (
            <tr
              key={want.id}
              aria-selected={selected.has(want.id)}
              className={cn(
                "h-row border-b border-border last:border-b-0",
                selected.has(want.id) && "bg-primary/12",
              )}
            >
              <td className="px-3">
                <Checkbox
                  aria-label={t("wants.table.selectRow", { name: want.name })}
                  checked={selected.has(want.id)}
                  onCheckedChange={(checked) => onSelect([want.id], checked === true)}
                />
              </td>
              <td className="px-3 py-1.5">
                <div className="flex items-center gap-3">
                  <CardThumb passcode={want.passcode} name={want.name} frame={want.frame} zoom />
                  <span className="min-w-0 truncate text-body-strong">{want.name}</span>
                </div>
              </td>
              <td className="px-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  {want.setCode ? (
                    <span className="truncate" title={want.setName ?? undefined}>
                      <span className="font-mono text-code">{want.setCode}</span>
                      {want.setName && (
                        <span className="text-caption text-fg-secondary"> · {want.setName}</span>
                      )}
                    </span>
                  ) : (
                    <span className="text-body text-fg-secondary">{t("wants.anySet")}</span>
                  )}
                  {want.rarity ? (
                    <span>
                      <RarityBadge rarity={want.rarity} full />
                    </span>
                  ) : (
                    <span className="text-caption text-fg-secondary">{t("wants.anyRarity")}</span>
                  )}
                </div>
              </td>
              <td className="px-3 text-right">
                <div className="flex flex-col items-end">
                  <span className="text-body-strong tabular-nums">×{want.quantity}</span>
                  {want.owned > 0 && (
                    <span className="text-caption whitespace-nowrap text-success tabular-nums">
                      {t("wants.owned", { count: want.owned })}
                    </span>
                  )}
                </div>
              </td>
              <td className="px-3 text-right">
                {want.maxPriceCents != null ? (
                  <div className="flex flex-col items-end gap-0.5">
                    <span className="text-body-strong tabular-nums">{format.money(want.maxPriceCents)}</span>
                    <WantState want={want} />
                  </div>
                ) : (
                  <span className="text-caption text-fg-secondary">{t("wants.noMax")}</span>
                )}
              </td>
              <td className="px-3 text-right">
                {want.price ? (
                  <div className="flex flex-col items-end whitespace-nowrap">
                    <span className="flex items-center gap-1.5">
                      <PriceTrend current={want.price.trendCents} reference={want.price.previousTrendCents} />
                      <span className="text-body-strong text-accent-text tabular-nums">
                        {format.money(want.price.trendCents)}
                      </span>
                    </span>
                    {want.price.previousTrendCents != null && (
                      <span className="text-caption text-fg-secondary tabular-nums">
                        {t("wants.previous", { price: format.money(want.price.previousTrendCents) })}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-caption text-fg-secondary">{t("wants.noPrice")}</span>
                )}
              </td>
              <td className="px-1">
                <div className="flex justify-end gap-0.5">
                  <IconButton
                    size="sm"
                    label={t("wants.viewOnCardmarket", { name: want.name })}
                    onClick={() =>
                      openExternal(
                        want.price
                          ? cardmarketProductUrl(want.price.idProduct)
                          : cardmarketUrl(want.englishName),
                      )
                    }
                  >
                    <ExternalLink aria-hidden className="size-4" />
                  </IconButton>
                  <IconButton
                    size="sm"
                    label={t("wants.edit", { name: want.name })}
                    onClick={() => openWantForm({ mode: "edit", want })}
                  >
                    <Pencil aria-hidden className="size-4" />
                  </IconButton>
                  <IconButton
                    size="sm"
                    label={t("wants.delete", { name: want.name })}
                    onClick={() => deleteWant(want)}
                    disabled={remove.isPending}
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </IconButton>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Under the maximum since the last price update (gold), under it (green), not yet, or nothing
 * without a price. */
function WantState({ want }: { want: Want }) {
  const { t } = useTranslation();
  if (!want.price) return null;
  if (!want.below) return <span className="text-caption text-fg-secondary">{t("wants.above")}</span>;
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full px-2 text-caption font-semibold whitespace-nowrap",
        want.newlyBelow ? "bg-accent/15 text-accent-text" : "bg-success/15 text-success",
      )}
    >
      <TrendingDown aria-hidden className="size-3.5" />
      {want.newlyBelow ? t("wants.newlyBelow") : t("wants.below")}
    </span>
  );
}
