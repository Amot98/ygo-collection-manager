/**
 * Dragging cards in the deck builder (dnd-kit): from the Database panel (a copy) and between or
 * within zones (a move). What each draggable and droppable carries, and where a drop lands.
 */
import type { DragMoveEvent, DragOverEvent, DraggableSyntheticListeners } from "@dnd-kit/core";
import {
  canAdd,
  type AddRefusal,
  type DeckCardInfo,
  type DeckLists,
  type Zone,
} from "@/features/decks/rules";

/** A row of the Database panel, or a copy in a zone. */
export type DragSource =
  { kind: "panel"; info: DeckCardInfo } | { kind: "tile"; zone: Zone; index: number; info: DeckCardInfo };

/** A zone (its empty space: the end), or the slot of one of its copies. */
export type DropTarget = { zone: Zone; index?: number };

/** Where a drop would land and whether it is refused: what the zones show while dragging. */
export type DropPreview = {
  /** The zone highlighted: the resolved one (an Extra Deck monster dropped on the Main goes to the Extra). */
  zone: Zone;
  /** Insertion position in that zone; `undefined`: at the end. */
  index?: number;
  refusal: AddRefusal | null;
  /** Dropping where it came from changes nothing. */
  same: boolean;
  name: string;
  /** The dragged copy's index when it is moved within this zone. */
  from?: number;
};

/**
 * How a zone makes room for a drop, as slots (positions in its grid): `moves` gives the slot each
 * tile goes to, for the tiles that move; `gap` is the empty slot left for a card coming from
 * elsewhere. Within a zone, the dragged copy itself goes to where it would land.
 */
export function makeRoom(
  count: number,
  preview: DropPreview | null,
): { moves: Map<number, number>; gap?: number } {
  const moves = new Map<number, number>();
  if (!preview || preview.same || preview.refusal) return { moves };
  const at = Math.min(preview.index ?? count, count);
  const from = preview.from;
  if (from === undefined) {
    for (let i = at; i < count; i++) moves.set(i, i + 1);
    return { moves, gap: at };
  }
  const to = at > from ? at - 1 : at;
  for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
    if (i === from) moves.set(i, to);
    else moves.set(i, from < to ? i - 1 : i + 1);
  }
  return { moves };
}

export const zoneId = (zone: Zone) => `zone:${zone}`;
export const slotId = (zone: Zone, index: number) => `slot:${zone}:${index}`;
export const tileId = (zone: Zone, index: number) => `tile:${zone}:${index}`;
export const rowId = (passcode: number) => `row:${passcode}`;

/** Before or after the copy hovered, by which half of it the dragged card's centre is over. */
function insertionIndex(event: DragOverEvent | DragMoveEvent, target: DropTarget): number | undefined {
  if (target.index === undefined) return undefined;
  const over = event.over?.rect;
  if (!over) return target.index;
  // The pointer, where there is one: the dragged element can be much wider than a tile (a row of
  // the Database panel), so its centre is not where the user points.
  const start = event.activatorEvent;
  const dragged = event.active.rect.current.translated;
  const x =
    start && "clientX" in start && typeof start.clientX === "number"
      ? start.clientX + event.delta.x
      : dragged
        ? dragged.left + dragged.width / 2
        : undefined;
  if (x === undefined) return target.index;
  return x > over.left + over.width / 2 ? target.index + 1 : target.index;
}

export function previewDrop(event: DragOverEvent | DragMoveEvent, lists: DeckLists): DropPreview | null {
  const source = event.active.data.current as DragSource | undefined;
  const target = event.over?.data.current as DropTarget | undefined;
  if (!source || !target) return null;
  const card = source.info.card;
  const index = insertionIndex(event, target);
  if (source.kind === "tile" && target.zone === source.zone) {
    return {
      zone: source.zone,
      index,
      refusal: null,
      same: index === source.index || index === source.index + 1,
      name: card.name,
      from: source.index,
    };
  }
  const { zone, refusal } = canAdd(lists, card, target.zone, { moving: source.kind === "tile" });
  const redirected = zone !== target.zone;
  if (source.kind === "tile" && zone === source.zone)
    return { zone, index: undefined, refusal: null, same: true, name: card.name };
  return { zone, index: redirected ? undefined : index, refusal, same: false, name: card.name };
}

/** One of dnd-kit's listeners, typed for the element it goes on (they come as plain functions). */
export function listener<E>(listeners: DraggableSyntheticListeners, name: "onPointerDown" | "onKeyDown") {
  return listeners?.[name] as ((event: E) => void) | undefined;
}
