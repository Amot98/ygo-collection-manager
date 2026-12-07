import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { ImageIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Frame } from "@/bindings";
import { artworkUrl } from "@/api/core";
import { FRAME_COLOR } from "@/domain/vocabulary";
import { cn } from "@/lib/cn";

const SIZES = {
  sm: "w-7.5 h-11",
  /** The Database panel's rows in the deck builder. */
  row: "w-8.5 h-12.5",
  /** The fan of a deck card. */
  fan: "w-15.5 h-22.5",
  /** One copy in a deck. */
  tile: "w-deck-tile-w h-deck-tile-h rounded-sm",
  md: "w-23 h-33.5",
  lg: "w-full aspect-[59/86]",
} as const;

/**
 * A card's artwork from the local cache (fetched on demand by the core). While it loads, or
 * when there is none, a frame-coloured placeholder stands in. With `zoom`, hovering shows the
 * artwork large beside it (a visual aid only: the name is always written next to the thumbnail).
 */
export function CardThumb({
  passcode,
  name,
  frame,
  size = "sm",
  zoom = false,
  className,
}: {
  passcode: number;
  name: string;
  frame: Frame | null;
  size?: keyof typeof SIZES;
  zoom?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const src = artworkUrl(passcode);
  const thumb = (
    <span
      className={cn(
        "relative inline-flex shrink-0 overflow-hidden rounded-xs border border-border bg-surface-sunken",
        SIZES[size],
        className,
      )}
    >
      {(!src || failed || !loaded) && (
        <span aria-hidden className="absolute inset-0 flex flex-col">
          <span className={cn("h-1/6", frame ? FRAME_COLOR[frame] : "bg-surface-hover")} />
          <span className="flex flex-1 items-center justify-center text-fg-disabled">
            <ImageIcon className="size-4" />
          </span>
          <span className={cn("h-1/4", frame ? FRAME_COLOR[frame] : "bg-surface-hover", "opacity-70")} />
        </span>
      )}
      {src && !failed && (
        <img
          src={src}
          alt={t("card.image", { name })}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn("relative size-full object-cover", !loaded && "opacity-0")}
        />
      )}
    </span>
  );
  if (!zoom || !src || failed) return thumb;
  return (
    <TooltipPrimitive.Root delayDuration={250} disableHoverableContent>
      <TooltipPrimitive.Trigger asChild>{thumb}</TooltipPrimitive.Trigger>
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
