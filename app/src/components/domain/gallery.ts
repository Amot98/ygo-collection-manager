import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CardKind } from "@/bindings";

/** The gallery's tile sizes (GalleryTile): S square and short, M and L 4:3. */
export type GallerySize = "S" | "M" | "L";

/** A card's type line: « Magie · Normale », « Démon · Lien · Syntoniseur »… */
export function useTypeLine() {
  const { t } = useTranslation();
  return (kind: Pick<CardKind, "frame" | "cardType" | "subtypes"> | null) => {
    if (!kind) return null;
    const { frame, cardType, subtypes } = kind;
    const parts =
      frame === "SPELL" || frame === "TRAP"
        ? [t(`frames.${frame}`), cardType && t(`types.${cardType}`)]
        : [
            cardType && t(`types.${cardType}`),
            t(`frames.${frame}`),
            ...subtypes.map((s) => t(`subtypes.${s}`)),
          ];
    return parts.filter(Boolean).join(" · ");
  };
}

const SIZE_KEY = "ygo.gallery.size";

/** The tile size, kept in this window's storage (a layout preference, like column widths). */
export function useGallerySize() {
  const [size, setSize] = useState<GallerySize>(() => {
    try {
      const stored = localStorage.getItem(SIZE_KEY);
      return stored === "S" || stored === "L" ? stored : "M";
    } catch {
      return "M";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(SIZE_KEY, size);
    } catch {
      // Storage refused: the size still applies until the window closes.
    }
  }, [size]);
  return [size, useCallback((next: GallerySize) => setSize(next), [])] as const;
}
