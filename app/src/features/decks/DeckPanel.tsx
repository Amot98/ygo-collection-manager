import { useDraggable } from "@dnd-kit/core";
import { Link } from "@tanstack/react-router";
import { GripVertical, Info } from "lucide-react";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  CardLanguage,
  DatabaseItem_Serialize as DatabaseItem,
  DatabaseQuery_Deserialize as DatabaseQuery,
} from "@/bindings";
import { useDatabaseSearch, useDatabaseStatus } from "@/api/queries";
import { CardThumb } from "@/components/domain/CardThumb";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { Switch } from "@/components/ui/switch";
import { useStoredWidths } from "@/lib/storedWidths";
import { FRAMES, MONSTER_FRAMES } from "@/domain/vocabulary";
import { listener, rowId, type DragSource } from "@/features/decks/dnd";
import {
  canAdd,
  countCopies,
  forbiddenInGenesys,
  infoOf,
  maxCopies,
  resolveZone,
  type DeckCardInfo,
  type DeckLists,
  type Zone,
} from "@/features/decks/rules";
import { QUICK_FILTERS, type DeckCheck, type QuickFilter } from "@/features/decks/search";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

const PAGE = 25;
/** 420 px by default, dragged by its left edge, remembered. */
const PANEL_DEFAULT = { panel: 420 };
const PANEL_LIMITS = { panel: { min: 320, max: 720 } };

function panelQuery(
  q: string,
  kind: QuickFilter,
  ownedOnly: boolean,
  lang: CardLanguage,
  size: number,
): DatabaseQuery {
  return {
    q: q.trim() || null,
    lang,
    page: 0,
    pageSize: size,
    sort: [],
    filters: {
      ownership: ownedOnly ? "owned" : null,
      frame:
        kind === "monsters"
          ? [...MONSTER_FRAMES]
          : kind === "spells"
            ? ["SPELL"]
            : kind === "traps"
              ? ["TRAP"]
              : // Tokens and Skill cards never go in a deck: the panel does not offer them.
                FRAMES.filter((f) => f !== "TOKEN" && f !== "SKILL"),
      extra: kind === "monsters" ? false : kind === "extra" ? true : null,
    },
  };
}

/**
 * The Database beside the deck: the top bar's search, quick filters, owned cards only, and a row
 * per card to drag onto a zone or add with « + Main » / « + Side ».
 */
export function DeckPanel({
  q,
  kind,
  ownedOnly,
  onKind,
  onOwnedOnly,
  lang,
  lists,
  check,
  onAdd,
}: {
  q: string;
  kind: QuickFilter;
  ownedOnly: boolean;
  onKind: (kind: QuickFilter) => void;
  onOwnedOnly: (on: boolean) => void;
  lang: CardLanguage;
  lists: DeckLists;
  check: DeckCheck;
  onAdd: (info: DeckCardInfo, zone: Zone) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const [size, setSize] = useState(PAGE);
  const [previous, setPrevious] = useState({ q, kind, ownedOnly });
  if (previous.q !== q || previous.kind !== kind || previous.ownedOnly !== ownedOnly) {
    setPrevious({ q, kind, ownedOnly });
    setSize(PAGE);
  }
  const { widths, setWidth, reset } = useStoredWidths("ygo.layout.deckPanel", PANEL_DEFAULT, PANEL_LIMITS);
  const status = useDatabaseStatus().data;
  const empty = status?.cards === 0;
  const results = useDatabaseSearch(panelQuery(q, kind, ownedOnly, lang, size), !empty);
  const total = results.data?.totalCount ?? 0;

  return (
    <aside
      aria-label={t("decks.panel.label")}
      className="relative flex shrink-0 flex-col border-l border-border bg-paper"
      style={{ width: widths.panel }} /* style-check: allow — the width the user dragged */
    >
      <ResizeHandle
        edge="left"
        label={t("decks.builder.resizePanel")}
        value={widths.panel}
        min={PANEL_LIMITS.panel.min}
        max={PANEL_LIMITS.panel.max}
        onResize={(value) => setWidth("panel", value)}
        onReset={() => reset("panel")}
      />
      <div className="relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pt-5 pb-6">
        <div className="flex items-baseline gap-2">
          <h2 className="flex-1 font-display text-h3">{t("decks.panel.title")}</h2>
          {results.data && (
            <span role="status" className="text-caption text-fg-secondary">
              {q.trim()
                ? t("decks.panel.results", { count: total, formatted: format.number(total), q: q.trim() })
                : t("decks.panel.all", { count: total, formatted: format.number(total) })}
            </span>
          )}
        </div>
        <div role="group" aria-label={t("decks.panel.quick")} className="flex flex-wrap gap-1.5">
          {QUICK_FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              onClick={() => onKind(value)}
              className={cn(
                "inline-flex h-7 items-center rounded-full border px-2.5 text-caption font-semibold transition-colors",
                kind === value
                  ? "border-border-active bg-primary/18 text-primary-text"
                  : "border-border text-fg-secondary hover:bg-surface-hover",
              )}
            >
              {t(`decks.panel.filters.${value}`)}
            </button>
          ))}
        </div>
        <label className="flex items-center justify-between gap-3 text-body">
          {t("decks.panel.ownedOnly")}
          <Switch checked={ownedOnly} onCheckedChange={onOwnedOnly} />
        </label>
        <p className="flex items-start gap-2 rounded-md bg-surface-sunken px-2.5 py-2 text-caption text-fg-secondary">
          <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("decks.panel.help")}
        </p>
        {empty ? (
          <div className="flex flex-col items-start gap-2 text-body text-fg-secondary">
            <p>{t("decks.panel.emptyDatabase")}</p>
            <Link
              to="/settings/$tab"
              params={{ tab: "data" }}
              className="font-semibold text-primary-text underline underline-offset-2"
            >
              {t("decks.panel.importDatabase")}
            </Link>
          </div>
        ) : results.isError ? (
          <div role="alert" className="flex flex-col items-start gap-2 text-body text-error">
            {t("decks.panel.error")}
            <Button variant="outlined" size="sm" onClick={() => void results.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        ) : results.isPending ? (
          <ul aria-hidden className="flex flex-col gap-1.5">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-17 rounded-md" />
            ))}
          </ul>
        ) : total === 0 ? (
          <p className="text-body text-fg-secondary">{t("decks.panel.empty")}</p>
        ) : (
          <>
            <ul className="flex flex-col gap-1.5">
              {results.data.items.map((item) => (
                <PanelRow key={item.card.passcode} item={item} lists={lists} check={check} onAdd={onAdd} />
              ))}
            </ul>
            {results.data.items.length < total && size < 100 && (
              <Button
                variant="outlined"
                loading={results.isFetching}
                onClick={() => setSize((s) => Math.min(100, s + PAGE))}
              >
                {t("decks.panel.more")}
              </Button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

const PanelRow = memo(function PanelRow({
  item,
  lists,
  check,
  onAdd,
}: {
  item: DatabaseItem;
  lists: DeckLists;
  check: DeckCheck;
  onAdd: (info: DeckCardInfo, zone: Zone) => void;
}) {
  const { t } = useTranslation();
  const info = infoOf(item);
  const { card } = item;
  const data: DragSource = { kind: "panel", info };
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: rowId(card.passcode),
    data,
  });
  const max = maxCopies(card);
  const inDeck = countCopies(lists, card.passcode).total;
  const atMax = inDeck >= max;
  const mainZone = resolveZone(card, "main");
  const forbidden = forbiddenInGenesys(card);

  const buttons = (["main", "side"] as const).map((requested) => {
    const zone = requested === "main" ? mainZone : "side";
    const refused = canAdd(lists, card, requested).refusal;
    return (
      <Button
        key={requested}
        variant="outlined"
        size="sm"
        className="px-2.5"
        disabled={
          refused?.reason === "copies" || refused?.reason === "banned" || refused?.reason === "notPlayable"
        }
        aria-label={t("decks.panel.addLabel", { name: card.name, zone: t(`decks.zoneTo.${zone}`) })}
        onClick={() => onAdd(info, requested)}
      >
        {t(`decks.panel.add.${zone}`)}
      </Button>
    );
  });

  // The name has the whole width; below it, what matters for a deck (copies in it, banlist or
  // Genesys points, copies owned), the buttons always on their right: the details wrap among
  // themselves instead of pushing the buttons to a line of their own.
  return (
    <li
      ref={setNodeRef}
      onPointerDown={listener<React.PointerEvent<HTMLLIElement>>(listeners, "onPointerDown")}
      className={cn(
        "flex items-center gap-2.5 rounded-md border border-border bg-surface px-2.5 py-2",
        isDragging && "opacity-40",
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        onKeyDown={listener<React.KeyboardEvent<HTMLButtonElement>>(listeners, "onKeyDown")}
        aria-label={t("decks.panel.drag", { name: card.name })}
        className="shrink-0 cursor-grab rounded-xs text-fg-secondary hover:text-fg"
      >
        <GripVertical aria-hidden className="size-3.5" />
      </button>
      <CardThumb passcode={card.passcode} name={card.name} frame={card.frame} size="row" zoom />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="line-clamp-2 text-body-strong" title={card.name}>
          {card.name}
        </span>
        <div className="flex items-center gap-2">
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-caption *:whitespace-nowrap">
            <span
              title={t("decks.panel.inDeckTitle", { count: inDeck, max })}
              className={cn(
                "inline-flex h-5.5 items-center rounded-full border px-1.5 font-mono tabular-nums",
                atMax ? "border-warning text-warning" : "border-border text-fg",
              )}
            >
              {atMax
                ? t("decks.panel.atMax", { count: inDeck, max })
                : t("decks.panel.inDeck", { count: inDeck, max })}
            </span>
            {check !== "genesys" && card.limit < 3 && (
              <span className={["text-error", "text-warning", "text-info"][card.limit]}>
                {t(`limits.${card.limit}`)}
              </span>
            )}
            {check === "genesys" &&
              (forbidden ? (
                <span className="text-error">{t("decks.panel.forbidden")}</span>
              ) : card.genesysPoints > 0 ? (
                <span className="rounded-full border border-accent px-1.5 font-mono text-accent-text">
                  {t("decks.panel.points", { points: card.genesysPoints })}
                </span>
              ) : null)}
            <span className={item.owned > 0 ? "text-success" : "text-fg-secondary"}>
              {item.owned > 0 ? t("decks.panel.owned", { count: item.owned }) : t("decks.panel.notOwned")}
            </span>
          </span>
          <span className="flex shrink-0 gap-1">{buttons}</span>
        </div>
      </div>
    </li>
  );
});
