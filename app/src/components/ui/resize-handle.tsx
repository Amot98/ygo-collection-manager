import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/cn";

const STEP = 16;

/**
 * A vertical splitter on the right edge of its (relative) parent — or its left edge, for a panel
 * on the right of the window: drag it, or focus it and use ← → (Home / End for the limits); a
 * double click restores the default width.
 */
export function ResizeHandle({
  label,
  value,
  min,
  max,
  onResize,
  onReset,
  edge = "right",
  className,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onResize: (value: number) => void;
  onReset: () => void;
  /** Which edge of the parent it sits on: dragging away from the parent widens it. */
  edge?: "right" | "left";
  className?: string;
}) {
  const sign = edge === "left" ? -1 : 1;
  const drag = useRef<{ x: number; value: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, value };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    onResize(drag.current.value + sign * (e.clientX - drag.current.x));
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next =
      e.key === "ArrowLeft"
        ? value - sign * STEP
        : e.key === "ArrowRight"
          ? value + sign * STEP
          : e.key === "Home"
            ? min
            : e.key === "End"
              ? max
              : null;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    onResize(next);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
      onDoubleClick={(e) => (e.stopPropagation(), onReset())}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "group absolute top-0 z-10 flex h-full w-3 cursor-col-resize touch-none justify-center select-none focus-visible:outline-offset-0",
        edge === "left" ? "-left-1.5" : "-right-1.5",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "h-full w-0.5 rounded-full transition-colors group-hover:bg-border-active group-focus-visible:bg-border-active",
          dragging && "bg-border-active",
        )}
      />
    </div>
  );
}
