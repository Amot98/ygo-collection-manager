import { useDraggable, useDroppable } from "@dnd-kit/core";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  Ban,
  Check,
  CircleCheck,
  Image as ImageIcon,
  Minus,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { artworkUrl } from "@/api/core";
import { AttributeIcon, BanlistIndicator, LevelIndicator } from "@/components/domain/chips";
import { CardThumb } from "@/components/domain/CardThumb";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import {
  listener,
  makeRoom,
  slotId,
  tileId,
  zoneId,
  type DragSource,
  type DropPreview,
} from "@/features/decks/dnd";
import {
  countCopies,
  forbiddenInGenesys,
  groupCopies,
  LIMITS,
  maxCopies,
  otherZone,
  ZONE_MAX,
  zoneBreakdown,
  type CardMap,
  type DeckCardInfo,
  type DeckLists,
  type Zone,
} from "@/features/decks/rules";
import type { DeckCheck, DeckView } from "@/features/decks/search";
import { cn } from "@/lib/cn";

export type ZoneActions = {
  /** One more copy in `zone`, the deck's rules permitting. */
  addOne: (info: DeckCardInfo, zone: Zone) => void;
  removeAt: (zone: Zone, index: number) => void;
  removeAll: (passcode: number) => void;
  /** Every copy of `passcode` in `zone`. */
  removeFromZone: (zone: Zone, passcode: number) => void;
  /** The list view's reordering: the card's copies `by` cards up (negative) or down. */
  moveGroup: (zone: Zone, passcode: number, by: number) => void;
  /** Main ↔ Side, Extra ↔ Side. */
  moveTo: (zone: Zone, index: number, to: Zone) => void;
  sort: (zone: Zone) => void;
  showInDatabase: (name: string) => void;
  /** Opens the card form on this card, to add copies to the collection. */
  addToCollection: (info: DeckCardInfo) => void;
  /** The card illustrating the deck; `null`: its first card again. */
  setCover: (passcode: number | null) => void;
};

/** One zone: its title, size against its limits, what it holds, its copies, and a drop target. */
export function ZoneSection({
  zone,
  lists,
  cards,
  check,
  owned,
  preview,
  cover,
  view,
  dragging,
  actions,
}: {
  zone: Zone;
  lists: DeckLists;
  cards: CardMap;
  check: DeckCheck;
  /** Which copies the collection covers, in order (the ownership check). */
  owned: boolean[];
  preview: DropPreview | null;
  /** The card chosen to illustrate the deck. */
  cover: number | null;
  /** One tile per copy, or names and quantities. */
  view: DeckView;
  dragging: boolean;
  actions: ZoneActions;
}) {
  const { t } = useTranslation();
  const list = lists[zone];
  const { setNodeRef } = useDroppable({ id: zoneId(zone), data: { zone } });
  const count = list.length;
  const max = ZONE_MAX[zone];
  const out = count > max || (zone === "main" && count < LIMITS.mainMin);
  const breakdown = zoneBreakdown(list, cards);
  const here = preview?.zone === zone && !preview.same ? preview : null;
  const title = t(`decks.zones.${zone}`);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  // The grid is measured as a drag starts: tiles all have the same size and touch.
  const grid = useRef<HTMLUListElement>(null);
  const hasTiles = count > 0;
  const [slot, setSlot] = useState<Slot | null>(null);
  useLayoutEffect(() => {
    const ul = grid.current;
    const li = ul?.firstElementChild as HTMLElement | null | undefined;
    if (!dragging || !ul || !li?.offsetWidth) return setSlot(null);
    setSlot({
      w: li.offsetWidth,
      h: li.offsetHeight,
      cols: Math.max(1, Math.floor((ul.clientWidth + 0.5) / li.offsetWidth)),
    });
  }, [dragging, view, hasTiles]);
  const made = makeRoom(count, here);
  const room = { ...made, extraRow: made.gap !== undefined && slot != null && count % slot.cols === 0 };

  return (
    <section
      ref={setNodeRef}
      aria-label={title}
      className={cn(
        "flex flex-col gap-3 rounded-lg border bg-paper px-4 pt-3.5 pb-4 transition-colors",
        // The highlight is an outline over the 1px border, not a thicker border: the zone's
        // content does not move when a card is dragged over it.
        here
          ? here.refusal
            ? "border-transparent bg-error/7 outline-2 -outline-offset-1 outline-error outline-dashed"
            : "border-transparent bg-primary/8 outline-2 -outline-offset-1 outline-border-active outline-dashed"
          : "border-border",
      )}
    >
      <div className="flex items-center gap-2.5">
        <h3 className="shrink-0 font-display text-h3 whitespace-nowrap">{title}</h3>
        <span
          aria-live="polite"
          aria-label={t("decks.zone.count", { zone: title, count })}
          className="inline-flex shrink-0 items-baseline gap-1 font-mono whitespace-nowrap"
        >
          <b
            className={cn("text-body-strong", count > max ? "text-error" : out ? "text-warning" : "text-fg")}
          >
            {count}
          </b>
          <span className="text-caption text-fg-secondary">{t(`decks.zone.limits.${zone}`)}</span>
        </span>
        {out ? (
          <TriangleAlert
            role="img"
            aria-label={t("decks.zone.problem")}
            className="size-4 shrink-0 text-warning"
          />
        ) : (
          <CircleCheck role="img" aria-label={t("decks.zone.ok")} className="size-4 shrink-0 text-success" />
        )}
        {here && (
          <span
            className={cn(
              "inline-flex h-6 shrink-0 items-center rounded-full px-2 text-caption font-semibold whitespace-nowrap",
              here.refusal ? "bg-error/15 text-error" : "bg-primary/15 text-primary-text",
            )}
          >
            {here.refusal ? t("decks.zone.dropRefused") : t("decks.zone.dropAdd", { name: here.name })}
          </span>
        )}
        <span className="ml-auto min-w-0 truncate text-caption text-fg-secondary">
          {zone === "extra"
            ? t("decks.zone.breakdownExtra", breakdown)
            : t("decks.zone.breakdownMain", breakdown)}
        </span>
        <Button
          variant="text"
          className="shrink-0"
          size="sm"
          onClick={() => actions.sort(zone)}
          disabled={count < 2}
          aria-label={t("decks.zone.sortLabel", { zone: title })}
        >
          <ArrowDownUp aria-hidden className="size-4" />
          {t("decks.zone.sort")}
        </Button>
      </div>
      {view === "list" && count > 0 ? (
        <ZoneList
          zone={zone}
          list={list}
          cards={cards}
          check={check}
          owned={owned}
          title={title}
          actions={actions}
        />
      ) : count === 0 ? (
        <p className="flex h-deck-tile-h items-center justify-center rounded-md border border-dashed border-border text-body text-fg-secondary">
          {t("decks.zone.dropHere")}
        </p>
      ) : (
        // Tiles touch, each padded by half the gap, so the pointer is always over one of them (no
        // gap where the drop falls back to the zone's end). While dragging, tiles slide aside to
        // make room with a transform: their layout, which the drop targets are measured from, never
        // changes, so what is under the pointer stays put.
        <ul
          ref={grid}
          aria-label={t("decks.tile.tiles", { zone: title })}
          className="relative -m-0.75 flex flex-wrap items-center"
          style={room.extraRow && slot ? { paddingBottom: slot.h } : undefined} // style-check: allow a row's room
        >
          {list.map((passcode, index) => {
            const to = slot ? room.moves.get(index) : undefined;
            const shift = to === undefined || !slot ? null : offset(slot, index, to);
            return (
              <Tile
                key={`${index}-${passcode}`}
                ref={(node) => {
                  tiles.current[index] = node;
                }}
                zone={zone}
                index={index}
                info={cards.get(passcode) ?? null}
                passcode={passcode}
                lists={lists}
                check={check}
                owned={owned[index] ?? false}
                cover={cover === passcode}
                dragging={dragging}
                shiftX={shift?.x ?? 0}
                shiftY={shift?.y ?? 0}
                actions={actions}
                focusAt={(i) => tiles.current[Math.max(0, Math.min(list.length - 1, i))]?.focus()}
              />
            );
          })}
          {room.gap !== undefined && slot && (
            <li
              aria-hidden
              className="absolute top-0 left-0 p-0.75"
              style={{ transform: translate(position(slot, room.gap)) }} // style-check: allow a slot's position
            >
              <span className="block h-deck-tile-h w-deck-tile-w rounded-sm border-2 border-dashed border-border-active bg-primary/8" />
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/** The size of a tile with its padding and how many fit on a row, measured as a drag starts. */
type Slot = { w: number; h: number; cols: number };
const position = (slot: Slot, k: number) => ({
  x: (k % slot.cols) * slot.w,
  y: Math.floor(k / slot.cols) * slot.h,
});
const offset = (slot: Slot, from: number, to: number) => {
  const a = position(slot, from);
  const b = position(slot, to);
  return { x: b.x - a.x, y: b.y - a.y };
};
const translate = ({ x, y }: { x: number; y: number }) => `translate3d(${x}px, ${y}px, 0)`;

const Tile = memo(function Tile({
  ref,
  zone,
  index,
  info,
  passcode,
  lists,
  check,
  owned,
  cover,
  dragging,
  shiftX,
  shiftY,
  actions,
  focusAt,
}: {
  ref: (node: HTMLButtonElement | null) => void;
  zone: Zone;
  index: number;
  info: DeckCardInfo | null;
  passcode: number;
  lists: DeckLists;
  check: DeckCheck;
  owned: boolean;
  /** This card illustrates the deck. */
  cover: boolean;
  dragging: boolean;
  /** How far the tile slides aside to make room for a drop, in pixels. */
  shiftX: number;
  shiftY: number;
  actions: ZoneActions;
  focusAt: (index: number) => void;
}) {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const name = info?.card.name ?? String(passcode);
  const data: DragSource | undefined = info ? { kind: "tile", zone, index, info } : undefined;
  const {
    setNodeRef: setDragRef,
    attributes,
    listeners,
    isDragging,
  } = useDraggable({ id: tileId(zone, index), data, disabled: !info });
  const { setNodeRef: setDropRef } = useDroppable({ id: slotId(zone, index), data: { zone, index } });
  const all = [...lists.main, ...lists.extra, ...lists.side];
  const before = [...lists.main, ...lists.extra, ...lists.side].slice(
    0,
    (zone === "main" ? 0 : zone === "extra" ? lists.main.length : lists.main.length + lists.extra.length) +
      index,
  );
  const copyIndex = before.filter((p) => p === passcode).length + 1;
  const copies = all.filter((p) => p === passcode).length;
  const forbidden = check === "genesys" && info != null && forbiddenInGenesys(info.card);
  const missing = check === "ownership" && !owned;
  const points = check === "genesys" && info && !forbidden ? info.card.genesysPoints : 0;
  const state =
    check === "ownership"
      ? `, ${owned ? t("decks.tile.owned") : t("decks.tile.missing")}`
      : forbidden
        ? `, ${t("decks.tile.forbidden")}`
        : points > 0
          ? `, ${t("decks.tile.points", { points })}`
          : check === "normal" && info && info.card.limit < 3
            ? `, ${t(`limits.${info.card.limit}`)}`
            : "";
  const label = `${t("decks.tile.label", { name, zone: t(`decks.zones.${zone}`), index: copyIndex, total: copies })}${state}${cover ? `, ${t("decks.tile.cover")}` : ""}`;
  const target = info ? otherZone(info.card, zone) : "side";

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (dragging) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      focusAt(index + 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      focusAt(index - 1);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      actions.removeAt(zone, index);
      focusAt(index);
    } else if (event.key.toLowerCase() === "s" && !event.ctrlKey && !event.metaKey && info) {
      event.preventDefault();
      actions.moveTo(zone, index, target);
    } else if (event.key === "Enter") {
      event.preventDefault();
      setMenuOpen(true);
    }
  };

  return (
    // The drop target is the slot, which stays put; only what is drawn in it slides aside.
    <li ref={setDropRef} className="flex p-0.75">
      <div
        className={cn("flex", dragging && "transition-transform duration-200 ease-out")}
        style={shiftX || shiftY ? { transform: translate({ x: shiftX, y: shiftY }) } : undefined} // style-check: allow a slide
      >
        <PopoverPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverPrimitive.Anchor asChild>
            <button
              type="button"
              ref={(node) => {
                ref(node);
                setDragRef(node);
              }}
              aria-label={label}
              title={name}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              {...attributes}
              role="button"
              onPointerDown={listener<React.PointerEvent<HTMLButtonElement>>(listeners, "onPointerDown")}
              onKeyDown={(event) => {
                if (event.code === "Space") listener<typeof event>(listeners, "onKeyDown")?.(event);
                else onKeyDown(event);
              }}
              onClick={() => setMenuOpen(true)}
              onContextMenu={(event) => {
                event.preventDefault();
                setMenuOpen(true);
              }}
              className={cn(
                "relative shrink-0 cursor-grab rounded-sm",
                isDragging && "opacity-40",
                missing && "outline-2 outline-offset-1 outline-error outline-dashed",
              )}
            >
              <span className={cn("block", missing && "opacity-42 grayscale", forbidden && "opacity-50")}>
                <CardThumb passcode={passcode} name={name} frame={info?.card.frame ?? null} size="tile" />
              </span>
              {check === "normal" && info && info.card.limit < 3 && <LimitBadge limit={info.card.limit} />}
              {cover && (
                <span
                  aria-hidden
                  className="absolute top-1 left-1 flex size-4.5 items-center justify-center rounded-full border border-accent bg-paper text-accent-text shadow-e2"
                >
                  <ImageIcon className="size-3" />
                </span>
              )}
              {check === "ownership" && owned && (
                <span className="absolute top-1 right-1 flex size-4.5 items-center justify-center rounded-full border border-success bg-paper text-success shadow-e2">
                  <Check aria-hidden className="size-3" />
                </span>
              )}
              {points > 0 && (
                <span
                  aria-hidden
                  className="absolute top-1 right-1 rounded-full border border-accent bg-paper px-1.5 font-mono text-overline text-accent-text shadow-e2"
                >
                  {points}
                </span>
              )}
              {(missing || forbidden) && (
                <span className="absolute inset-x-0 bottom-0 rounded-b-sm bg-error py-0.5 text-center text-caption font-semibold text-error-fg">
                  {missing ? t("decks.tile.missingBand") : t("decks.tile.forbiddenBand")}
                </span>
              )}
            </button>
          </PopoverPrimitive.Anchor>
          <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content
              side="right"
              align="start"
              sideOffset={8}
              collisionPadding={16}
              aria-label={name}
              className="z-50 flex w-deck-menu flex-col gap-2 rounded-md border border-border bg-surface-elevated p-2 shadow-e2"
            >
              {info && <CardMenuPreview info={info} lists={lists} />}
              <div role="group" className="flex flex-col">
                <MenuButton
                  onClick={() => {
                    actions.moveTo(zone, index, target);
                    setMenuOpen(false);
                  }}
                  shortcut="S"
                >
                  <Undo2 aria-hidden className="size-4" />
                  {target === "side"
                    ? t("decks.menu.toSide")
                    : target === "extra"
                      ? t("decks.menu.toExtra")
                      : t("decks.menu.toMain")}
                </MenuButton>
                <MenuButton
                  onClick={() => {
                    actions.removeAt(zone, index);
                    setMenuOpen(false);
                  }}
                  shortcut="Suppr"
                >
                  <Trash2 aria-hidden className="size-4" />
                  {t("decks.menu.removeOne")}
                </MenuButton>
                <MenuButton
                  onClick={() => {
                    actions.setCover(cover ? null : passcode);
                    setMenuOpen(false);
                  }}
                >
                  <ImageIcon aria-hidden className="size-4" />
                  {cover ? t("decks.menu.uncover") : t("decks.menu.cover")}
                </MenuButton>
                {info && (
                  <MenuButton
                    onClick={() => {
                      setMenuOpen(false);
                      actions.addToCollection(info);
                    }}
                  >
                    <Plus aria-hidden className="size-4" />
                    {t("decks.menu.addToCollection")}
                  </MenuButton>
                )}
                <MenuButton
                  onClick={() => {
                    actions.showInDatabase(name);
                    setMenuOpen(false);
                  }}
                >
                  <Search aria-hidden className="size-4" />
                  {t("decks.menu.showInDatabase")}
                </MenuButton>
                <MenuButton
                  danger
                  onClick={() => {
                    actions.removeAll(passcode);
                    setMenuOpen(false);
                  }}
                >
                  <Trash2 aria-hidden className="size-4" />
                  {t("decks.menu.removeAll", { count: copies })}
                </MenuButton>
              </div>
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        </PopoverPrimitive.Root>
      </div>
    </li>
  );
});

function LimitBadge({ limit }: { limit: number }) {
  const tone = ["border-error text-error", "border-warning text-warning", "border-info text-info"][limit];
  return (
    <span
      aria-hidden
      className={cn(
        "absolute bottom-1 left-1 flex size-4.5 items-center justify-center rounded-full border bg-paper font-mono text-overline shadow-e2",
        tone,
      )}
    >
      {limit}
    </span>
  );
}

function CardMenuPreview({ info, lists }: { info: DeckCardInfo; lists: DeckLists }) {
  const { t } = useTranslation();
  const { card } = info;
  const counts = countCopies(lists, card.passcode);
  return (
    <div className="flex items-start gap-3 rounded-sm bg-surface-sunken p-2">
      <CardThumb passcode={card.passcode} name={card.name} frame={card.frame} />
      <div className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-body-strong">{card.name}</span>
        <span className="flex flex-wrap items-center gap-2 text-caption text-fg-secondary">
          {t(`frames.${card.frame}`)}
          {card.attribute && <AttributeIcon attribute={card.attribute} withLabel={false} />}
          <LevelIndicator frame={card.frame} level={card.level} />
        </span>
        <span className="font-mono text-caption text-fg-secondary tabular-nums">
          {t("decks.menu.counts", { ...counts, max: maxCopies(card) })}
        </span>
        <span className={cn("text-caption", info.owned > 0 ? "text-success" : "text-fg-secondary")}>
          {info.owned > 0 ? t("decks.panel.owned", { count: info.owned }) : t("decks.panel.notOwned")}
        </span>
      </div>
    </div>
  );
}

function MenuButton({
  children,
  onClick,
  shortcut,
  danger = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  shortcut?: string;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-control-md items-center gap-2 rounded-sm px-2 text-left text-body hover:bg-surface-hover",
        danger ? "text-error" : "text-fg",
      )}
    >
      {children}
      {shortcut && <kbd className="ml-auto font-mono text-caption text-fg-secondary">{shortcut}</kbd>}
    </button>
  );
}

/**
 * The list view: each card once, with its quantity, in the order it first appears. A row adds or
 * removes a copy, moves the card up or down, takes it out of the zone; hovering its name shows
 * the artwork. Each check writes its state on the row: banlist, Genesys points, copies missing.
 */
function ZoneList({
  zone,
  list,
  cards,
  check,
  owned,
  title,
  actions,
}: {
  zone: Zone;
  list: number[];
  cards: CardMap;
  check: DeckCheck;
  owned: boolean[];
  title: string;
  actions: ZoneActions;
}) {
  const { t } = useTranslation();
  const groups = groupCopies(list);
  const missing = new Map<number, number>();
  list.forEach((p, i) => {
    if (!owned[i]) missing.set(p, (missing.get(p) ?? 0) + 1);
  });
  // A moved row keeps the focus on the button that moved it (on the other one at an end).
  const root = useRef<HTMLUListElement>(null);
  const moved = useRef<{ passcode: number; dir: "up" | "down" } | null>(null);
  useLayoutEffect(() => {
    const last = moved.current;
    if (!last) return;
    moved.current = null;
    const row = root.current?.querySelector(`[data-row="${last.passcode}"]`);
    const other = last.dir === "up" ? "down" : "up";
    const button =
      row?.querySelector<HTMLButtonElement>(`[data-move="${last.dir}"]:not(:disabled)`) ??
      row?.querySelector<HTMLButtonElement>(`[data-move="${other}"]:not(:disabled)`);
    button?.focus();
  }, [list]);

  return (
    <ul ref={root} aria-label={t("decks.builder.listTitle", { zone: title })} className="flex flex-col">
      {groups.map(([passcode, quantity], row) => {
        const info = cards.get(passcode);
        const name = info?.card.name ?? String(passcode);
        const lacking = check === "ownership" ? (missing.get(passcode) ?? 0) : 0;
        const forbidden = check === "genesys" && info != null && forbiddenInGenesys(info.card);
        const points = check === "genesys" && info && !forbidden ? info.card.genesysPoints : 0;
        const move = (dir: "up" | "down") => {
          actions.moveGroup(zone, passcode, dir === "up" ? -1 : 1);
          moved.current = { passcode, dir };
        };
        return (
          <li
            key={passcode}
            data-row={passcode}
            className="group flex min-h-control-md items-center gap-3 border-b border-border px-1 last:border-b-0 hover:bg-surface-hover"
          >
            <span className="w-6 shrink-0 text-right font-mono text-body-strong tabular-nums">
              {quantity}
            </span>
            <CardName passcode={passcode} name={name} />
            <span className="flex shrink-0 items-center gap-3">
              {check === "normal" && info && <BanlistIndicator limit={info.card.limit} />}
              {forbidden && (
                <RowState tone="error" icon={<Ban aria-hidden className="size-3.5" />}>
                  {t("decks.tile.forbiddenBand")}
                </RowState>
              )}
              {points > 0 && (
                <span className="rounded-full border border-accent px-2 font-mono text-caption text-accent-text tabular-nums">
                  {quantity > 1
                    ? t("decks.row.pointsMany", { points, count: quantity, total: points * quantity })
                    : t("decks.row.points", { points })}
                </span>
              )}
              {check === "ownership" &&
                (lacking > 0 ? (
                  <RowState tone="error" icon={<TriangleAlert aria-hidden className="size-3.5" />}>
                    {t("decks.row.missing", { count: lacking })}
                  </RowState>
                ) : (
                  <RowState tone="success" icon={<Check aria-hidden className="size-3.5" />}>
                    {t("decks.tile.owned")}
                  </RowState>
                ))}
            </span>
            <span
              role="group"
              aria-label={t("decks.row.actions", { name })}
              className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
            >
              {info && (
                <IconButton
                  size="sm"
                  label={t("decks.row.addOne", { name })}
                  onClick={() => actions.addOne(info, zone)}
                >
                  <Plus aria-hidden className="size-4" />
                </IconButton>
              )}
              <IconButton
                size="sm"
                label={t("decks.row.removeOne", { name })}
                onClick={() => actions.removeAt(zone, list.lastIndexOf(passcode))}
              >
                <Minus aria-hidden className="size-4" />
              </IconButton>
              <IconButton
                size="sm"
                data-move="up"
                label={t("decks.row.up", { name })}
                disabled={row === 0}
                onClick={() => move("up")}
              >
                <ArrowUp aria-hidden className="size-4" />
              </IconButton>
              <IconButton
                size="sm"
                data-move="down"
                label={t("decks.row.down", { name })}
                disabled={row === groups.length - 1}
                onClick={() => move("down")}
              >
                <ArrowDown aria-hidden className="size-4" />
              </IconButton>
              <IconButton
                size="sm"
                label={t("decks.row.removeAll", { name, count: quantity })}
                onClick={() => actions.removeFromZone(zone, passcode)}
                className="hover:text-error"
              >
                <Trash2 aria-hidden className="size-4" />
              </IconButton>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A card's name in the list; hovering it shows the artwork large beside it (a visual aid only). */
function CardName({ passcode, name }: { passcode: number; name: string }) {
  const src = artworkUrl(passcode);
  const text = <span className="min-w-0 flex-1 truncate text-body">{name}</span>;
  if (!src) return text;
  return (
    <TooltipPrimitive.Root delayDuration={200} disableHoverableContent>
      <TooltipPrimitive.Trigger asChild>{text}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side="right"
          align="start"
          sideOffset={12}
          collisionPadding={16}
          aria-hidden
          className="pointer-events-none z-50 w-card-zoom overflow-hidden rounded-md border border-border bg-surface-elevated shadow-e3"
        >
          <img src={src} alt="" className="block aspect-[59/86] w-full object-cover" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

function RowState({
  tone,
  icon,
  children,
}: {
  tone: "error" | "success";
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-caption font-semibold",
        tone === "error" ? "text-error" : "text-success",
      )}
    >
      {icon}
      {children}
    </span>
  );
}
