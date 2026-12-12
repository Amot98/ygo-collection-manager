import * as CollapsiblePrimitive from "@radix-ui/react-collapsible";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  ChevronDown,
  ExternalLink,
  Eye,
  LayoutGrid,
  Heart,
  ListPlus,
  PencilLine,
  Plus,
  RotateCcw,
  SearchX,
  ServerCrash,
  Table2,
  Trash2,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  CardPrinting_Serialize as CardPrinting,
  DatabaseItem_Serialize as DatabaseItem,
  DatabaseRarity,
  PrintingPrice_Serialize as PrintingPrice,
} from "@/bindings";
import { toCoreError } from "@/api/core";
import {
  useCard,
  useCardPrices,
  useChoosePriceRarity,
  useDatabaseSearch,
  useDatabaseStatus,
  useRemovePriceProduct,
  useSettings,
} from "@/api/queries";
import { CardThumb } from "@/components/domain/CardThumb";
import {
  AttributeIcon,
  BanlistIndicator,
  FrameChip,
  LevelIndicator,
  OwnershipBadge,
  RarityBadge,
} from "@/components/domain/chips";
import { CardFacts, RarityName } from "@/components/domain/CardFacts";
import { CardPreview } from "@/components/domain/CardPreview";
import {
  GalleryGrid,
  GallerySizeToggle,
  GallerySkeleton,
  GalleryTile,
  TileAction,
} from "@/components/domain/GalleryTile";
import { useGallerySize, useTypeLine, type GallerySize } from "@/components/domain/gallery";
import { ActiveFilterChip } from "@/components/domain/layout";
import { Price, PriceTrend, Sparkline } from "@/components/domain/price";
import { exactNameQuery } from "@/lib/exactName";
import { EmptyState } from "@/components/feedback/EmptyState";
import { resultsHint } from "@/components/layout/resultsHint";
import { StatsBand } from "@/components/layout/StatsBand";
import { useUiState } from "@/components/layout/UiState";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Skeleton, Spinner } from "@/components/ui/misc";
import { Tooltip } from "@/components/ui/tooltip";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import {
  FILTER_RARITIES,
  FRAME_COLOR,
  RARITIES,
  RARITY_CODE,
  cardmarketProductUrl,
  cardmarketUrl,
  statValue,
} from "@/domain/vocabulary";
import { activeFilterCount, withoutFilters } from "@/features/collection/search";
import { useDatabaseNavigation } from "@/features/database/navigation";
import { PrintingsDialog } from "@/features/database/PrintingsDialog";
import { splitQuoted } from "@/features/database/quoted";
import {
  DATABASE_FILTER_KEYS,
  DATABASE_PAGE_SIZE,
  toDatabaseQuery,
  type DatabaseSearch,
  type DatabaseSortKey,
} from "@/features/database/search";
import { Pagination } from "@/features/results/Pagination";
import { SortMenu } from "@/features/results/SortMenu";
import { FirstLaunch } from "@/features/welcome/FirstLaunch";
import { AssistantReading } from "@/features/assistant/Assistant";
import { DATABASE_EXAMPLES } from "@/features/assistant/examples";
import { openExternal } from "@/lib/external";
import { cn } from "@/lib/cn";
import { useFormat } from "@/lib/format";

const SORT_FIELDS: readonly DatabaseSortKey["field"][] = ["NAME", "ARCHETYPE", "LEVEL", "ATK", "DEF"];

/** La Database: the Database, searched and filtered, one card per row. */
export function DatabasePage() {
  const { t } = useTranslation();
  const search = useSearch({ from: "/database" });
  const go = useDatabaseNavigation();
  const navigate = useNavigate();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const status = useDatabaseStatus();
  const empty = status.data?.cards === 0;
  const query = toDatabaseQuery(search, lang);
  const results = useDatabaseSearch(query, !empty);
  const filterCount = activeFilterCount(search, DATABASE_FILTER_KEYS);
  const [gallerySize, setGallerySize] = useGallerySize();
  const inGallery = search.view === "gallery";
  // One « Prix par impression » table open at a time: opening another card's closes this one.
  const [pricesOpenKey, setPricesOpenKey] = useState<string | null>(null);

  if (empty) return <FirstLaunch />;

  const total = results.data?.totalCount ?? null;
  const items = results.data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <StatsBand
        results={total}
        resultsHint={resultsHint(t, search.q?.trim() || query.ask || undefined, filterCount)}
      />
      {query.ask && (
        <AssistantReading
          ask={query.ask}
          reading={results.data?.reading}
          onAsk={(ask) => go((s) => ({ ...s, ask }))}
          examples={DATABASE_EXAMPLES}
          elsewhere={{
            label: t("assistant.searchCollection"),
            open: () => void navigate({ to: "/collection", search: { ask: query.ask ?? undefined } }),
          }}
        />
      )}
      <Toolbar
        search={search}
        total={total}
        gallerySize={inGallery ? gallerySize : undefined}
        onGallerySize={setGallerySize}
      />

      {results.isPending && (inGallery ? <GallerySkeleton size={gallerySize} /> : <ListSkeleton />)}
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
              {query.ask && (
                <Button variant="outlined" onClick={() => go((s) => ({ ...s, ask: undefined }))}>
                  {t("assistant.clear")}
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

      {items.length > 0 && inGallery && <DatabaseGallery items={items} size={gallerySize} />}
      {items.length > 0 && !inGallery && (
        <ul aria-label={t("nav.database")} className="flex flex-col gap-3">
          {items.map((item) => {
            const key = `${item.card.passcode}-${item.printing?.set ?? ""}`;
            return (
              <li key={key}>
                <DatabaseCard
                  item={item}
                  pricesOpen={pricesOpenKey === key}
                  onPricesOpenChange={(open) => setPricesOpenKey(open ? key : null)}
                  onArchetype={(archetype) => go((s) => ({ ...s, archetype: [archetype] }))}
                />
              </li>
            );
          })}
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

function Toolbar({
  search,
  total,
  gallerySize,
  onGallerySize,
}: {
  search: DatabaseSearch;
  total: number | null;
  /** In the gallery: the tile size, set beside the view switch. */
  gallerySize?: GallerySize;
  onGallerySize: (size: GallerySize) => void;
}) {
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
        {gallerySize && <GallerySizeToggle value={gallerySize} onChange={onGallerySize} />}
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

/** Opens the form on a Database card: the set is pre-filled when the list is filtered by one. */
function useAddFromDatabase() {
  const { openCardForm } = useUiState();
  return (item: DatabaseItem) =>
    openCardForm({
      mode: "add",
      passcode: item.card.passcode,
      name: item.card.name,
      set: item.printing?.set,
      archetype: item.card.archetype,
    });
}

/** One Database card: artwork, identity, text, rarities; possession and price aside. */
export function DatabaseCard({
  item,
  onArchetype,
  pricesOpen,
  onPricesOpenChange,
}: {
  item: DatabaseItem;
  onArchetype: (archetype: string) => void;
  /** Whether its « Prix par impression » table is open: the list keeps one open at a time. */
  pricesOpen: boolean;
  onPricesOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const add = useAddFromDatabase();
  const showCopies = useShowCopies();
  const { openWantForm } = useUiState();
  const [printingsOpen, setPrintingsOpen] = useState(false);
  const { card, printing, price, owned, printingsCount } = item;
  const subtitle = [
    card.cardType && t(`types.${card.cardType}`),
    ...card.subtypes.map((s) => t(`subtypes.${s}`)),
  ]
    .filter(Boolean)
    .join(" / ");
  const id = `card-${card.passcode}-${printing?.set ?? ""}`;

  return (
    <CollapsiblePrimitive.Root open={pricesOpen} onOpenChange={onPricesOpenChange} asChild>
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
              <IconButton
                size="sm"
                label={t("database.printings.open", { name: card.name })}
                onClick={() => setPrintingsOpen(true)}
              >
                <ListPlus aria-hidden className="size-4" />
              </IconButton>
              <IconButton
                size="sm"
                label={t("database.toWants", { name: card.name })}
                onClick={() =>
                  openWantForm({
                    mode: "add",
                    passcode: card.passcode,
                    name: card.name,
                    setCode: item.printing?.set,
                  })
                }
              >
                <Heart aria-hidden className="size-4" />
              </IconButton>
              <PrintingsDialog
                passcode={card.passcode}
                name={card.name}
                open={printingsOpen}
                onOpenChange={setPrintingsOpen}
              />
            </div>
          </div>

          <div className="flex w-database-aside shrink-0 flex-col items-start gap-2 border-l border-border pl-4">
            <OwnershipBadge owned={owned} />
            <MarketPrice item={item} />
            <div className="mt-auto flex w-full flex-col items-start gap-1.5">
              <div className="grid w-full grid-cols-2 gap-1.5">
                <Button size="sm" variant="tonal" className="gap-1.5 px-2" onClick={() => add(item)}>
                  <Plus aria-hidden className="size-4 shrink-0" />
                  {t("database.add")}
                </Button>
                <Button
                  size="sm"
                  variant="outlined"
                  className="gap-1.5 px-2"
                  aria-label={t("common.viewOnCardmarket", { name: card.name })}
                  onClick={() => openExternal(cardmarketUrl(card.name))}
                >
                  <ExternalLink aria-hidden className="size-4 shrink-0" />
                  {t("common.cardmarket")}
                </Button>
              </div>
              {owned > 0 && (
                <Button size="sm" variant="outlined" className="w-full" onClick={() => showCopies(card.name)}>
                  <Eye aria-hidden className="size-4" />
                  {t("database.viewCopies", { count: owned })}
                </Button>
              )}
              {/* A printing without a Cardmarket product yet (one the user added) still opens the
                  table, its prices empty. */}
              {(price || printingsCount > 0) && (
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

/** The gallery view (docs/DESIGN.md › Galerie): the collection's tiles, for cards to add. */
function DatabaseGallery({ items, size }: { items: DatabaseItem[]; size: GallerySize }) {
  const { t } = useTranslation();
  const format = useFormat();
  const add = useAddFromDatabase();
  const typeLine = useTypeLine();
  const [previewed, setPreviewed] = useState<number | null>(null);
  const showCopies = useShowCopies();
  const small = size === "S";
  const preview = previewed != null ? items[previewed] : undefined;

  return (
    <>
      <GalleryGrid size={size} label={t("nav.database")}>
        {items.map((item, index) => {
          const { card, printing, price, owned } = item;
          const rarities = printing ? byRarity(knownRarities(printing.rarities)) : [];
          const code = printing ? `${printing.set}-${printing.number}` : null;
          return (
            <GalleryTile
              key={`${card.passcode}-${printing?.set ?? ""}`}
              size={size}
              passcode={card.passcode}
              name={card.name}
              frame={card.frame}
              rarity={rarities[0] ?? null}
              moreRarities={Math.max(rarities.length - 1, 0)}
              price={
                price
                  ? printing
                    ? format.money(price.trendCents)
                    : t("database.from", { price: format.money(price.trendCents) })
                  : null
              }
              quantity={owned}
              quantityLabel={t("card.owned", { count: owned })}
              quantityPill={false}
              typeLine={typeLine(card)}
              onPreview={() => setPreviewed(index)}
              actions={
                <>
                  <TileAction label={`${t("database.add")} ${card.name}`} onClick={() => add(item)}>
                    <Plus aria-hidden className="size-4" />
                  </TileAction>
                  <span className="ml-auto flex items-center gap-0.5">
                    <TileAction
                      label={t("gallery.preview", { name: card.name })}
                      onClick={() => setPreviewed(index)}
                    >
                      <Eye aria-hidden className="size-4" />
                    </TileAction>
                    <TileAction
                      label={t("common.viewOnCardmarket", { name: card.name })}
                      onClick={() => openExternal(cardmarketUrl(card.name))}
                    >
                      <ExternalLink aria-hidden className="size-4" />
                    </TileAction>
                  </span>
                </>
              }
              footer={
                small ? (
                  <span className="flex min-w-0 items-center gap-1.5 font-mono text-code text-fg-secondary">
                    <span
                      aria-hidden
                      className={cn("size-1.5 shrink-0 rounded-full", FRAME_COLOR[card.frame])}
                    />
                    <span className="truncate">
                      {code ?? t("form.printings", { count: item.printingsCount })}
                    </span>
                  </span>
                ) : (
                  <>
                    <span
                      className={cn(
                        "truncate",
                        code ? "font-mono text-code" : "text-caption text-fg-secondary",
                      )}
                    >
                      {code ?? t("form.printings", { count: item.printingsCount })}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      {card.limit < 3 && <LimitChip limit={card.limit} />}
                      <OwnershipBadge owned={owned} />
                    </span>
                  </>
                )
              }
            />
          );
        })}
      </GalleryGrid>
      <CardPreview
        index={previewed ?? 0}
        total={items.length}
        onMove={setPreviewed}
        onClose={() => setPreviewed(null)}
        card={
          preview
            ? {
                passcode: preview.card.passcode,
                name: preview.card.name,
                frame: preview.card.frame,
                typeLine: typeLine(preview.card),
                chips: (
                  <>
                    {preview.printing && (
                      <span className="flex flex-wrap items-center gap-3">
                        {byRarity(knownRarities(preview.printing.rarities)).map((r) => (
                          <RarityName key={r} rarity={r} />
                        ))}
                        <span className="font-mono text-code text-fg-secondary">
                          {preview.printing.set}-{preview.printing.number}
                        </span>
                      </span>
                    )}
                    <span className="flex flex-wrap items-center gap-1.5">
                      <FrameChip frame={preview.card.frame} />
                      <OwnershipBadge owned={preview.owned} />
                    </span>
                  </>
                ),
                details: <CardFacts card={preview.card} />,
                price: <MarketPrice item={preview} />,
                actions: (
                  <>
                    <Button
                      onClick={() => {
                        setPreviewed(null);
                        add(preview);
                      }}
                    >
                      <Plus aria-hidden className="size-4" />
                      {t("database.add")}
                    </Button>
                    {preview.owned > 0 && (
                      <Button variant="outlined" onClick={() => showCopies(preview.card.name)}>
                        <Eye aria-hidden className="size-4" />
                        {t("database.viewCopies", { count: preview.owned })}
                      </Button>
                    )}
                    <Button variant="outlined" onClick={() => openExternal(cardmarketUrl(preview.card.name))}>
                      <ExternalLink aria-hidden className="size-4" />
                      {t("common.cardmarket")}
                    </Button>
                  </>
                ),
              }
            : null
        }
      />
    </>
  );
}

/** Rarest first, so a tile shows the printing's best rarity. */
function byRarity<R extends string>(rarities: readonly R[]): R[] {
  // Foil Rare reads as a Rare; Unknown is below everything.
  const rank = (r: R) =>
    r === "UNKNOWN" ? -1 : r === "FOIL_RARE" ? 1.5 : RARITIES.indexOf(r as (typeof RARITIES)[number]);
  return [...rarities].sort((a, b) => rank(b) - rank(a));
}

/** The banlist status as a small numbered disc, its name as tooltip and accessible name. */
function LimitChip({ limit }: { limit: number }) {
  const { t } = useTranslation();
  return (
    <Tooltip label={t(`limits.${limit}`)}>
      <span
        aria-label={t(`limits.${limit}`)}
        className={cn(
          "inline-flex size-5 items-center justify-center rounded-full border text-overline",
          limit === 0
            ? "border-error text-error"
            : limit === 1
              ? "border-warning text-warning"
              : "border-info text-info",
        )}
      >
        {limit}
      </span>
    </Tooltip>
  );
}

function MarketPrice({ item }: { item: DatabaseItem }) {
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

/**
 * « Prix du marché par impression »: every Cardmarket product of the card, then the printings no
 * product prices yet (one the user added, until the next price import), their prices empty.
 */
function PricesPanel({ passcode }: { passcode: number }) {
  const { t } = useTranslation();
  const format = useFormat();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const prices = useCardPrices(passcode);
  const detail = useCard(passcode, lang);
  const remove = useRemovePriceProduct("remove");
  const restore = useRemovePriceProduct("restore");
  if (prices.isPending || detail.isPending) return <Spinner label={t("states.loading")} />;
  const all = prices.data ?? [];
  // The products the user removed (not the card: a rarity Cardmarket lists by mistake) are listed
  // apart, to be restored.
  const rows = all.filter((r) => !r.removed);
  const removed = all.filter((r) => r.removed);
  const unpriced = unpricedPrintings(detail.data?.printings ?? [], all);
  if (rows.length === 0 && removed.length === 0 && unpriced.length === 0)
    return <p className="text-caption text-fg-secondary">{t("database.noPrices")}</p>;
  // A set code standing for several Cardmarket expansions (LOB, its reprints, its 25th
  // anniversary edition): each row then says which one it comes from.
  const expansions = new Map<string, Set<number>>();
  for (const row of rows)
    expansions.set(row.setCode, (expansions.get(row.setCode) ?? new Set()).add(row.idExpansion));
  const severalExpansions = (row: PrintingPrice) => (expansions.get(row.setCode)?.size ?? 0) > 1;
  const updated = all.reduce(
    (latest, r) => (r.updatedAt > latest ? r.updatedAt : latest),
    all[0]?.updatedAt ?? "",
  );
  const label = (row: PrintingPrice) =>
    severalExpansions(row)
      ? (row.expansionName ?? t("database.expansionNumber", { id: row.idExpansion }))
      : (row.setName ?? row.productName);
  const rarityName = (row: PrintingPrice) => (row.rarity ? t(`rarities.${row.rarity}`) : "");
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-body-strong">{t("database.pricesTitle")}</h4>
        {updated && (
          <span className="text-caption text-fg-secondary">
            {t("database.pricesSource", { date: format.date(updated) })}
          </span>
        )}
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
                <span className="text-fg-secondary">{label(row)}</span>
                {row.version != null && (
                  <span className="text-caption text-fg-secondary"> · V{row.version}</span>
                )}
                <span className="ml-2 inline-flex items-center gap-2 align-middle">
                  {row.rarity && <RarityBadge rarity={row.rarity} full />}
                  {row.rarity && row.rarityEstimated && (
                    <span className="text-caption text-fg-secondary">{t("database.rarityEstimated")}</span>
                  )}
                  {row.rarityChosen && (
                    <span className="text-caption text-fg-secondary">{t("database.rarityChosen")}</span>
                  )}
                  <RarityChoice row={row} />
                  <IconButton
                    size="sm"
                    label={t("database.viewProductOnCardmarket", { set: row.setCode })}
                    onClick={() => openExternal(cardmarketProductUrl(row.idProduct))}
                  >
                    <ExternalLink aria-hidden className="size-4" />
                  </IconButton>
                  <IconButton
                    size="sm"
                    label={t("database.removeProduct", { set: row.setCode, rarity: rarityName(row) }).trim()}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(row.idProduct)}
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </IconButton>
                </span>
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
          {unpriced.map((printing) => (
            <tr key={`${printing.set}|${printing.rarity}`} className="border-t border-border">
              <td className="py-1.5">
                <span className="font-mono text-code">{printing.set}</span>{" "}
                <span className="text-fg-secondary">{printing.setName}</span>
                <span className="ml-2 inline-flex items-center gap-2 align-middle">
                  {printing.rarity !== "UNKNOWN" && <RarityBadge rarity={printing.rarity} full />}
                  <span className="text-caption text-fg-secondary">{t("card.unpriced")}</span>
                </span>
              </td>
              <td className="py-1.5 text-right">
                <Price cents={null} accent />
              </td>
              <td className="py-1.5 text-right">
                <Price cents={null} />
              </td>
              <td className="py-1.5 text-right">
                <Price cents={null} />
              </td>
              <td className="py-1.5 text-right">
                <Price cents={null} />
              </td>
              <td className="py-1.5 pl-4" />
            </tr>
          ))}
        </tbody>
      </table>
      {removed.length > 0 && (
        <section aria-labelledby={`removed-products-${passcode}`} className="flex flex-col gap-1">
          <h5 id={`removed-products-${passcode}`} className="text-caption font-semibold text-fg-secondary">
            {t("database.removedProducts")}
          </h5>
          <ul className="flex flex-col">
            {removed.map((row) => (
              <li key={row.idProduct} className="flex items-center gap-2 text-body text-fg-secondary">
                <span className="font-mono text-code">{row.setCode}</span>
                <span>{label(row)}</span>
                {row.version != null && <span className="text-caption"> · V{row.version}</span>}
                {row.rarity && <RarityBadge rarity={row.rarity} full />}
                <Button
                  size="sm"
                  variant="text"
                  aria-label={t("database.restoreProduct", {
                    set: row.setCode,
                    rarity: rarityName(row),
                  }).trim()}
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(row.idProduct)}
                >
                  <RotateCcw aria-hidden className="size-4" />
                  {t("database.printings.restore")}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/**
 * The card's printings in a set where Cardmarket has no product of it (removed ones included: the
 * user already dealt with that set), one per (set, rarity).
 */
function unpricedPrintings(printings: CardPrinting[], products: PrintingPrice[]): CardPrinting[] {
  const seen = new Set<string>();
  return printings.filter((p) => {
    const key = `${p.set}|${p.rarity}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return !products.some((r) => r.setCode === p.set);
  });
}

/**
 * « Rareté… »: the user tells which rarity a Cardmarket product is — those the Database knows for
 * the card in the set first, then every other one (its lists miss some) — or gives it back to the
 * import.
 */
function RarityChoice({ row }: { row: PrintingPrice }) {
  const { t } = useTranslation();
  const choose = useChoosePriceRarity();
  const others = FILTER_RARITIES.filter(
    (rarity): rarity is DatabaseRarity => !row.setRarities.includes(rarity as DatabaseRarity),
  );
  const item = (rarity: DatabaseRarity) => (
    <MenuItem
      key={rarity}
      disabled={row.rarityChosen && row.rarity === rarity}
      onSelect={() => choose.mutate({ idProduct: row.idProduct, rarity })}
    >
      <RarityName rarity={rarity} />
    </MenuItem>
  );
  return (
    <Menu>
      <MenuTrigger
        aria-label={t("database.chooseRarity", { set: row.setCode })}
        className="inline-flex size-control-sm items-center justify-center rounded-md text-fg-secondary hover:bg-surface-hover hover:text-fg"
      >
        <PencilLine aria-hidden className="size-4" />
      </MenuTrigger>
      <MenuContent align="start">
        {row.setRarities.map(item)}
        {row.setRarities.length > 0 && <MenuSeparator />}
        {row.setRarities.length > 0 && <MenuLabel>{t("database.otherRarities")}</MenuLabel>}
        {others.map(item)}
        {row.rarityChosen && <MenuSeparator />}
        {row.rarityChosen && (
          <MenuItem onSelect={() => choose.mutate({ idProduct: row.idProduct, rarity: null })}>
            {t("database.rarityAutomatic")}
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
}

/**
 * « Voir les exemplaires (n) »: the collection, searched for this card's name in the same quoted
 * form as « Voir dans la Database » the other way (`"""Une Affaire pour K9"""`).
 */
function useShowCopies() {
  const navigate = useNavigate();
  return (name: string) => void navigate({ to: "/collection", search: { q: exactNameQuery(name) } });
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
          <Skeleton className="h-24 w-database-aside" />
        </div>
      ))}
    </div>
  );
}
