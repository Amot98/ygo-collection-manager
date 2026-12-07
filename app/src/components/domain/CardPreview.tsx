import { ChevronLeft, ChevronRight } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Frame } from "@/bindings";
import { CardThumb } from "@/components/domain/CardThumb";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Kbd } from "@/components/ui/misc";

/**
 * The whole card, from a gallery tile (its illustration, clicked or Espace, or its eye): the full image
 * beside what the tile says, with the page's actions. ← and → move through the page's cards;
 * Échap closes and gives the focus back to the tile.
 */
export function CardPreview({
  card,
  index,
  total,
  onMove,
  onClose,
}: {
  card: {
    passcode: number;
    name: string;
    frame: Frame | null;
    /** Rarity, language, condition… as chips. */
    chips: ReactNode;
    typeLine: string | null;
    /** Anything more the page knows: stats, the card's text. */
    details?: ReactNode;
    price: ReactNode;
    actions: ReactNode;
  } | null;
  index: number;
  total: number;
  onMove: (index: number) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const move = (delta: number) => {
    const next = index + delta;
    if (next >= 0 && next < total) onMove(next);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      move(1);
    }
  };
  return (
    <Dialog open={card != null} onOpenChange={(open) => !open && onClose()}>
      {card && (
        <DialogContent
          title={card.name}
          description={t("gallery.position", { index: index + 1, total })}
          width="xl"
          className="max-w-dialog-preview"
          onKeyDown={onKeyDown}
        >
          <div className="flex flex-col gap-6 sm:flex-row">
            <div className="w-card-preview max-w-full shrink-0">
              <CardThumb
                key={card.passcode}
                passcode={card.passcode}
                name={card.name}
                frame={card.frame}
                size="lg"
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="flex flex-col gap-2">{card.chips}</div>
              {card.typeLine && <p className="text-body text-fg-secondary">{card.typeLine}</p>}
              {card.details}
              <div className="font-display text-h2">{card.price}</div>
              <div className="flex flex-wrap items-center gap-2">{card.actions}</div>
              <div className="mt-auto flex items-center gap-2">
                <IconButton label={t("gallery.previous")} disabled={index === 0} onClick={() => move(-1)}>
                  <ChevronLeft aria-hidden className="size-5" />
                </IconButton>
                <IconButton label={t("gallery.next")} disabled={index >= total - 1} onClick={() => move(1)}>
                  <ChevronRight aria-hidden className="size-5" />
                </IconButton>
              </div>
              <p className="flex flex-wrap items-center gap-1.5 text-caption text-fg-secondary">
                <Kbd>←</Kbd>
                <Kbd>→</Kbd> {t("gallery.hintMove")} ·<Kbd>{t("gallery.escape")}</Kbd>{" "}
                {t("gallery.hintClose")}
              </p>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
