import * as CollapsiblePrimitive from "@radix-ui/react-collapsible";
import { useSearch } from "@tanstack/react-router";
import { ChevronDown, ExternalLink, Eye, LayoutGrid, Plus, SearchX, ServerCrash, Table2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  CatalogueItem_Serialize as CatalogueItem,
  CollectionCard_Serialize as CollectionCard,
} from "@/bindings";
import { toCoreError } from "@/api/core";
import {
  useCardPrices,
  useCatalogueSearch,
  useCatalogueStatus,
  useOwnership,
  useSettings,
} from "@/api/queries";
import { CardThumb } from "@/components/domain/CardThumb";
import {
  AttributeIcon,
  BanlistIndicator,
  FrameChip,
  LevelIndicator,
  OwnershipBadge,
  PrintingDetails,
} from "@/components/domain/chips";
import { ActiveFilterChip } from "@/components/domain/layout";
import { Price, PriceTrend, Sparkline } from "@/components/domain/price";
import { EmptyState } from "@/components/feedback/EmptyState";
import { StatsBand } from "@/components/layout/StatsBand";
import { useUiState } from "@/components/layout/UiState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton, Spinner } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { RARITY_CODE, cardmarketUrl, statValue } from "@/domain/vocabulary";
import { activeFilterCount, withoutFilters } from "@/features/collection/search";
import { useDatabaseNavigation } from "@/features/database/navigation";
import { splitQuoted } from "@/features/database/quoted";
import {
  DATABASE_FILTER_KEYS,
  DATABASE_PAGE_SIZE,
  toCatalogueQuery,
  type DatabaseSearch,
  type DatabaseSortKey,
} from "@/features/database/search";
import { Pagination } from "@/features/results/Pagination";
import { SortMenu } from "@/features/results/SortMenu";
import { FirstLaunch } from "@/features/welcome/FirstLaunch";
import { openExternal } from "@/lib/external";
import { cn } from "@/lib/cn";
import { useFormat } from "@/lib/format";

const SORT_FIELDS: readonly DatabaseSortKey["field"][] = ["NAME", "ARCHETYPE", "LEVEL", "ATK", "DEF"];

/** La Database: the catalogue, searched and filtered, one card per row. */
export function DatabasePage() {
  const { t } = useTranslation();
  const search = useSearch({ from: "/database" });
  const go = useDatabaseNavigation();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const status = useCatalogueStatus();
  const empty = status.data?.cards === 0;
  const query = toCatalogueQuery(search, lang);
  const results = useCatalogueSearch(query, !empty);
  const filterCount = activeFilterCount(search, DATABASE_FILTER_KEYS);

  if (empty) return <FirstLaunch />;

  const total = results.data?.totalCount ?? null;
  const items = results.data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <StatsBand
        results={total}
        resultsHint={
          filterCount ? t("stats.resultsHint", { count: filterCount }) : t("stats.resultsHintNone")
        }
      />
      <Toolbar search={search} total={total} />

      {results.isPending && <ListSkeleton />}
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
      {results.data && items.length === 0 && (
        <EmptyState
          icon={SearchX}
          title={t("states.noResult")}
          actions={
            <>
              {filterCount > 0 && (
                <Button variant="outlined" onClick={() => go((s) => withoutFilters(s, DATABASE_FILTER_KEYS))}>
                  {t("states.removeFilters")}
                </Button>
              )}
              {query.q && (
                <Button variant="outlined" onClick={() => go((s) => ({ ...s, q: undefined }))}>
                  {t("states.clearSearch")}
                </Button>
              )}
            </>
          }
        >
          {query.q && <p>{t("states.noResultQuery", { q: query.q })}</p>}
          {filterCount > 0 && <p>{t("states.noResultFilters", { count: filterCount })}</p>}
        </EmptyState>
      )}

      {items.length > 0 && search.view === "gallery" && <CatalogueGallery items={items} />}
      {items.length > 0 && search.view !== "gallery" && (
        <ul aria-label={t("nav.database")} className="flex flex-col gap-3">
          {items.map((item) => (
            <li key={`${item.card.passcode}-${item.printing?.set ?? ""}`}>
              <CatalogueCard
                item={item}
                onArchetype={(archetype) => go((s) => ({ ...s, archetype: [archetype] }))}
              />
            </li>
          ))}
        </ul>
      )}

      {results.data && total != null && total > 0 && (
        <Pagination
          page={query.page}
          pageSize={DATABASE_PAGE_SIZE}
          total={total}
          onPage={(page) => go((s) => ({ ...s, page }), { keepPage: true })}
        />
      )}
    </div>
  );
}

function Toolbar({ search, total }: { search: DatabaseSearch; total: number | null }) {
  const { t } = useTranslation();
  const format = useFormat();
  const go = useDatabaseNavigation();
  const chips: { key: string; label: string; value: string; remove: () => void }[] = [];
  const clear =
    (...keys: (keyof DatabaseSearch)[]) =>
    () =>
      go((s) => ({ ...s, ...Object.fromEntries(keys.map((k) => [k, undefined])) }));
  const list = (key: keyof DatabaseSearch, label: string, render: (v: string) => string) => {
    const values = search[key] as (string | number)[] | undefined;
    if (values?.length)
      chips.push({ key, label, value: values.map((v) => render(String(v))).join(", "), remove: clear(key) });
  };
  const range = (key: string, label: string, min?: number, max?: number) => {
    if (min != null || max != null)
      chips.push({
        key,
        label,
        value: `${min ?? "…"} – ${max ?? "…"}`,
        remove: clear(`min${key}` as keyof DatabaseSearch, `max${key}` as keyof DatabaseSearch),
      });
  };
  if (search.set)
    chips.push({ key: "set", label: t("filters.set"), value: search.set, remove: clear("set") });
  if (search.ownership && search.ownership !== "any")
    chips.push({
      key: "ownership",
      label: t("filters.ownership"),
      value: t(search.ownership === "owned" ? "filters.ownershipOwned" : "filters.ownershipMissing"),
      remove: clear("ownership"),
    });
  list("rarity", t("filters.rarity"), (r) => RARITY_CODE[r as keyof typeof RARITY_CODE] ?? r);
  list("limit", t("filters.banlist"), (l) => t(`limits.${l}`));
  list("frame", t("filters.frame"), (f) => t(`frames.${f}`));
  list("attribute", t("filters.attribute"), (a) => t(`attributes.${a}`));
  list("type", t("filters.type"), (v) => t(`types.${v}`));
  list("subtype", t("filters.ability"), (v) => t(`subtypes.${v}`));
  range("Level", t("filters.level"), search.minLevel, search.maxLevel);
  range("Atk", t("filters.atk"), search.minAtk, search.maxAtk);
  range("Def", t("filters.def"), search.minDef, search.maxDef);
  list("archetype", t("filters.archetype"), (v) => v);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-body-strong tabular-nums">
        {total == null ? "" : t("toolbar.cards", { count: total, formatted: format.number(total) })}
      </span>
      {chips.map((chip) => (
        <ActiveFilterChip key={chip.key} label={chip.label} value={chip.value} onRemove={chip.remove} />
      ))}
      {chips.length > 0 && (
        <Button variant="text" size="sm" onClick={() => go((s) => withoutFilters(s, DATABASE_FILTER_KEYS))}>
          {t("common.clearAll")}
        </Button>
      )}
      <div className="ml-auto flex items-center gap-2">
        <SortMenu
          fields={SORT_FIELDS}
          value={search.sort ?? []}
          onChange={(sort) => go((s) => ({ ...s, sort: sort.length ? sort : undefined }), { keepPage: true })}
          defaultLabel={search.q ? t("sort.relevance") : t("sort.fields.NAME")}
        />
        <SegmentedGroup<"table" | "gallery">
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
                  {t("toolbar.list")}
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
          ]}
        />
      </div>
    </div>
  );
}

/** Opens the form on a catalogue card: the set is pre-filled when the list is filtered by one. */
function useAddFromCatalogue() {
  const { openCardForm } = useUiState();
  return (item: CatalogueItem) =>
    openCardForm({
      mode: "add",
      passcode: item.card.passcode,
      name: item.card.name,
      set: item.printing?.set,
      archetype: item.card.archetype,
    });
}

/** One catalogue card: artwork, identity, text, rarities; possession and price aside. */
export function CatalogueCard({
  item,
  onArchetype,
}: {
  item: CatalogueItem;
  onArchetype: (archetype: string) => void;
}) {
  const { t } = useTranslation();
  const add = useAddFromCatalogue();
  const [copiesOpen, setCopiesOpen] = useState(false);
  const [pricesOpen, setPricesOpen] = useState(false);
  const { card, printing, price, owned, printingsCount } = item;
  const subtitle = [
    card.cardType && t(`types.${card.cardType}`),
    ...card.subtypes.map((s) => t(`subtypes.${s}`)),
  ]
    .filter(Boolean)
    .join(" / ");
  const id = `card-${card.passcode}-${printing?.set ?? ""}`;

  return (
    <CollapsiblePrimitive.Root open={pricesOpen} onOpenChange={setPricesOpen} asChild>
      <article
        aria-labelledby={id}
        className={cn(
          "flex flex-col rounded-md border bg-paper",
          pricesOpen ? "border-primary" : "border-border",
        )}
      >
        <div className="flex gap-4 p-4">
          <CardThumb passcode={card.passcode} name={card.name} frame={card.frame} size="md" zoom />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h3 id={id} className="font-display text-h3">
                {card.name}
              </h3>
              {card.archetype && (
                <span className="text-caption text-fg-secondary">
                  {t("card.archetype")}{" "}
                  <button
                    type="button"
                    onClick={() => onArchetype(card.archetype ?? "")}
                    className="text-primary-text hover:underline"
                  >
                    {card.archetype}
                  </button>
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-fg-secondary">
              <FrameChip frame={card.frame} />
              {card.attribute && <AttributeIcon attribute={card.attribute} />}
              {subtitle && <span>{subtitle}</span>}
              <LevelIndicator frame={card.frame} level={card.level} />
            </div>
            {(card.atk != null || card.limit < 3) && (
              <div className="flex flex-wrap items-center gap-3">
                {card.atk != null && (
                  <span className="font-mono text-code font-semibold tabular-nums">
                    {t("card.atk")} {statValue(card.atk)}
                    {card.frame !== "LINK" && ` / ${t("card.def")} ${statValue(card.def)}`}
                  </span>
                )}
                <BanlistIndicator limit={card.limit} />
              </div>
            )}
            {card.description && <CardText id={`${id}-text`} text={card.description} />}
            <div className="mt-auto flex flex-wrap items-center gap-1.5 text-caption text-fg-secondary">
              {printing ? (
                <>
                  <span>{t("card.number")}</span>
                  <span className="mr-3 font-mono text-code text-fg">
                    {printing.set}-{printing.number}
                  </span>
                  <span>{t("card.rarities", { count: knownRarities(printing.rarities).length })}</span>
                  <span className="font-semibold text-fg">
                    {knownRarities(printing.rarities)
                      .map((r) => t(`rarities.${r}`))
                      .join(", ")}
                  </span>
                </>
              ) : (
                <span>{t("form.printings", { count: printingsCount })}</span>
              )}
            </div>
          </div>

          <div className="flex w-catalogue-aside shrink-0 flex-col items-start gap-2 border-l border-border pl-4">
            <OwnershipBadge owned={owned} />
            <MarketPrice item={item} />
            <div className="mt-auto flex flex-col items-start gap-1.5">
              <div className="flex items-center gap-1">
                <Button size="sm" variant="tonal" onClick={() => add(item)}>
                  <Plus aria-hidden className="size-4" />
                  {t("database.add")}
                </Button>
                <IconButton
                  size="sm"
                  label={t("common.viewOnCardmarket", { name: card.name })}
                  onClick={() => openExternal(cardmarketUrl(card.name))}
                >
                  <ExternalLink aria-hidden className="size-4" />
                </IconButton>
              </div>
              {owned > 0 && (
                <Button size="sm" variant="outlined" onClick={() => setCopiesOpen(true)}>
                  <Eye aria-hidden className="size-4" />
                  {t("database.viewCopies", { count: owned })}
                </Button>
              )}
              {price && (
                <CollapsiblePrimitive.Trigger asChild>
                  <Button size="sm" variant="text">
                    {pricesOpen ? t("common.hide") : t("database.showPrices")}
                    <ChevronDown
                      aria-hidden
                      className={cn("size-4 transition-transform", pricesOpen && "rotate-180")}
                    />
                  </Button>
                </CollapsiblePrimitive.Trigger>
              )}
            </div>
          </div>
        </div>
        <CollapsiblePrimitive.Content className="mx-4 mb-4 rounded-md border border-border bg-surface-sunken px-4 py-3">
          {pricesOpen && <PricesPanel passcode={card.passcode} />}
        </CollapsiblePrimitive.Content>
        {copiesOpen && (
          <CopiesDialog passcode={card.passcode} name={card.name} onClose={() => setCopiesOpen(false)} />
        )}
      </article>
    </CollapsiblePrimitive.Root>
  );
}

/** « Inconnue » says nothing next to a known rarity; alone, it is all there is to say. */
function knownRarities<R extends string>(rarities: readonly R[]): readonly R[] {
  const known = rarities.filter((r) => r !== "UNKNOWN");
  return known.length > 0 ? known : rarities;
}

/**
 * A card's text, two lines at first. « Lire la suite » appears only when the text is cut: the
 * clamp is measured, not guessed from the length, so it follows the column's width.
 */
/** The card text, clamped to two lines; each quoted name in it searches the Database. */
function CardText({ id, text }: { id: string; text: string }) {
  const { t } = useTranslation();
  const go = useDatabaseNavigation();
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [clamped, setClamped] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || open) return;
    const measure = () => setClamped(node.scrollHeight > node.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open, text]);
  return (
    <div className="flex flex-col items-start gap-0.5">
      <p
        id={id}
        ref={ref}
        className={cn("text-body whitespace-pre-line text-fg-secondary", !open && "line-clamp-2")}
      >
        {splitQuoted(text).map((part, i) =>
          part.term ? (
            <button
              key={i}
              type="button"
              aria-label={t("database.searchQuoted", { term: part.term })}
              onClick={() => go((s) => ({ ...withoutFilters(s, DATABASE_FILTER_KEYS), q: part.term }))}
              className="rounded-xs text-primary-text underline decoration-dotted underline-offset-2 hover:decoration-solid"
            >
              {part.text}
            </button>
          ) : (
            part.text
          ),
        )}
      </p>
      {(clamped || open) && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="inline-flex items-center gap-1 rounded-xs text-caption text-primary-text hover:underline"
        >
          {open ? t("database.textLess") : t("database.textMore")}
          <ChevronDown aria-hidden className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        </button>
      )}
    </div>
  );
}

/** The gallery view: artwork first, price and add. */
function CatalogueGallery({ items }: { items: CatalogueItem[] }) {
  const { t } = useTranslation();
  const add = useAddFromCatalogue();
  return (
    <ul aria-label={t("nav.database")} className="grid grid-cols-gallery gap-4">
      {items.map((item) => (
        <li key={`${item.card.passcode}-${item.printing?.set ?? ""}`}>
          <article className="flex h-full flex-col gap-2 rounded-md border border-border bg-paper p-2">
            <div className="relative">
              <CardThumb
                passcode={item.card.passcode}
                name={item.card.name}
                frame={item.card.frame}
                size="lg"
              />
              {item.owned > 0 && (
                <span className="absolute top-2 right-2 rounded-xs bg-surface-elevated px-1.5 text-body-strong tabular-nums">
                  ×{item.owned}
                </span>
              )}
            </div>
            <h3 className="truncate text-body-strong" title={item.card.name}>
              {item.card.name}
            </h3>
            <div className="mt-auto flex items-center justify-between gap-2">
              <MarketPrice item={item} compact />
              <IconButton
                size="sm"
                label={`${t("database.add")} ${item.card.name}`}
                onClick={() => add(item)}
              >
                <Plus aria-hidden className="size-4" />
              </IconButton>
            </div>
          </article>
        </li>
      ))}
    </ul>
  );
}

function MarketPrice({ item, compact = false }: { item: CatalogueItem; compact?: boolean }) {
  const { t } = useTranslation();
  const format = useFormat();
  const { price, printing } = item;
  if (!price) return <span className="text-caption text-fg-secondary">{t("card.unpriced")}</span>;
  const amount = printing ? (
    <Price cents={price.trendCents} accent />
  ) : (
    <span className="text-accent-text tabular-nums">
      {t("database.from", { price: format.money(price.trendCents) })}
    </span>
  );
  if (compact) return <span className="text-body-strong">{amount}</span>;
  return (
    <div className="flex flex-col items-start gap-0.5">
      {printing && <span className="text-caption text-fg-secondary">{t("database.trend")}</span>}
      <span className="flex items-baseline gap-2">
        <span className="text-h2 font-semibold">{amount}</span>
        <PriceTrend current={price.trendCents} reference={price.avg30Cents} />
      </span>
      <Sparkline points={price.history} />
    </div>
  );
}

/** « Prix du marché par impression »: every Cardmarket product of the card. */
function PricesPanel({ passcode }: { passcode: number }) {
  const { t } = useTranslation();
  const format = useFormat();
  const prices = useCardPrices(passcode);
  if (prices.isPending) return <Spinner label={t("states.loading")} />;
  const rows = prices.data ?? [];
  if (rows.length === 0) return <p className="text-caption text-fg-secondary">{t("database.noPrices")}</p>;
  const updated = rows.reduce(
    (latest, r) => (r.updatedAt > latest ? r.updatedAt : latest),
    rows[0]?.updatedAt ?? "",
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-body-strong">{t("database.pricesTitle")}</h4>
        <span className="text-caption text-fg-secondary">
          {t("database.pricesSource", { date: format.date(updated) })}
        </span>
      </div>
      <table className="w-full text-body">
        <thead className="text-left text-caption text-fg-secondary">
          <tr>
            <th className="py-1 font-semibold">{t("database.printing")}</th>
            <th className="py-1 text-right font-semibold">{t("database.trend")}</th>
            <th className="py-1 text-right font-semibold">{t("database.avg1")}</th>
            <th className="py-1 text-right font-semibold">{t("database.avg7")}</th>
            <th className="py-1 text-right font-semibold">{t("database.avg30")}</th>
            <th className="py-1 pl-4 font-semibold">{t("database.history")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.idProduct} className="border-t border-border">
              <td className="py-1.5">
                <span className="font-mono text-code">{row.setCode}</span>{" "}
                <span className="text-fg-secondary">{row.setName ?? row.productName}</span>
                {row.version != null && (
                  <span className="text-caption text-fg-secondary"> · V{row.version}</span>
                )}
                {!row.exactMatch && (
                  <span className="ml-2 text-caption text-warning">{t("database.approximate")}</span>
                )}
              </td>
              <td className="py-1.5 text-right">
                <Price cents={row.trendCents} accent />
              </td>
              <td className="py-1.5 text-right">
                <Price cents={row.avg1Cents} />
              </td>
              <td className="py-1.5 text-right">
                <Price cents={row.avg7Cents} />
              </td>
              <td className="py-1.5 text-right">
                <Price cents={row.avg30Cents} />
              </td>
              <td className="py-1.5 pl-4">
                <Sparkline points={row.history} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** « Voir les exemplaires (n) »: the rows held of this card; one opens the edit form. */
function CopiesDialog({ passcode, name, onClose }: { passcode: number; name: string; onClose: () => void }) {
  const { t } = useTranslation();
  const ownership = useOwnership([passcode]);
  const { openCardForm } = useUiState();
  const copies: CollectionCard[] = ownership.data?.[0]?.copies ?? [];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title={t("database.copiesTitle", { name })} width="lg">
        {ownership.isPending ? (
          <Spinner label={t("states.loading")} />
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {copies.map((copy) => (
              <li key={copy.id}>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openCardForm({ mode: "edit", card: copy });
                  }}
                  className="flex w-full items-center gap-3 px-1 py-2 text-left hover:bg-surface-hover"
                >
                  <span className="w-24 font-mono text-code">{copy.set}</span>
                  <PrintingDetails
                    rarity={copy.rarity}
                    language={copy.language}
                    condition={copy.condition}
                    firstEdition={copy.firstEdition}
                  />
                  <span className="ml-auto tabular-nums">×{copy.quantity}</span>
                  <Price cents={copy.priceCents} className="w-20 text-right" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex gap-4 rounded-md border border-border bg-paper p-4">
          <Skeleton className="h-33.5 w-23" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-5 w-64" />
            <Skeleton className="h-4 w-96" />
            <Skeleton className="h-4 w-full" />
          </div>
          <Skeleton className="h-24 w-catalogue-aside" />
        </div>
      ))}
    </div>
  );
}
