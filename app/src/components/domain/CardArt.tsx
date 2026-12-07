import { ImageIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Frame } from "@/bindings";
import { artworkUrl } from "@/api/core";
import { FRAME_COLOR } from "@/domain/vocabulary";
import { cn } from "@/lib/cn";

/**
 * A card's illustration alone, cut out of the whole card image (src/theme/art.css): 4:3 framed
 * high, or square for the small gallery tiles. While it loads, or in the web build, a
 * frame-tinted placeholder stands in; when the image cannot be had, the placeholder says so.
 */
export function CardArt({
  passcode,
  name,
  frame,
  shape = "wide",
  className,
}: {
  passcode: number;
  name: string;
  frame: Frame | null;
  shape?: "wide" | "square";
  className?: string;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const src = artworkUrl(passcode);
  return (
    <span
      className={cn("card-art bg-surface-sunken", className)}
      data-shape={shape}
      data-layout={frame === "PENDULUM" ? "pendulum" : "standard"}
    >
      {(!src || !loaded) && !failed && (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center">
          <span
            className={cn("absolute inset-0 opacity-25", frame ? FRAME_COLOR[frame] : "bg-surface-hover")}
          />
          <ImageIcon className="relative size-5 text-fg-secondary" />
        </span>
      )}
      {failed && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center text-caption text-fg-secondary">
          <ImageIcon aria-hidden className="size-6" />
          {t("gallery.artMissing")}
        </span>
      )}
      {src && !failed && (
        <img
          src={src}
          alt={t("card.image", { name })}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn(!loaded && "opacity-0")}
        />
      )}
    </span>
  );
}
