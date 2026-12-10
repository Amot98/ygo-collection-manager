import { Images, LoaderCircle, Plus, RotateCw, ScanText, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ScanPhoto_Serialize as ScanPhoto } from "@/bindings";
import { useRetryScanPhoto, useScanInbox, useSettleScanPhoto } from "@/api/queries";
import { CardThumb } from "@/components/domain/CardThumb";
import { useUiState } from "@/components/layout/UiState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";

/**
 * « Photos à valider » (D22): the new photos of the scan folder, read by the core. The top bar's
 * button shows only while cards wait; each photo opens the card form filled from it, or is
 * dismissed.
 */
export function ScanInboxButton() {
  const { t } = useTranslation();
  const inbox = useScanInbox().data;
  const [open, setOpen] = useState(false);
  const photos = inbox?.photos ?? [];
  // Photos without a card (holiday photos, mostly) do not call for attention: the button counts
  // the cards to add and the photos being read, and shows only while there are some.
  const waiting = photos.filter((p) => p.status === "READING" || (p.recognition?.cards.length ?? 0) > 0);
  if (!inbox?.dir || (waiting.length === 0 && !open)) return null;
  const reading = photos.some((p) => p.status === "READING");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outlined" size="lg" onClick={() => setOpen(true)}>
        {reading ? (
          <LoaderCircle aria-hidden className="size-5 animate-spin" />
        ) : (
          <Images aria-hidden className="size-5" />
        )}
        {t("scan.button", { count: waiting.length })}
      </Button>
      {open && <ScanInboxContent photos={photos} dir={inbox.dir} onClose={() => setOpen(false)} />}
    </Dialog>
  );
}

function ScanInboxContent({
  photos,
  dir,
  onClose,
}: {
  photos: ScanPhoto[];
  dir: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { openCardForm } = useUiState();
  const settle = useSettleScanPhoto();
  const retry = useRetryScanPhoto();
  const withoutCard = photos.filter((p) => p.status === "FAILED" || p.recognition?.cards.length === 0);

  const add = (photo: ScanPhoto) => {
    onClose();
    openCardForm({
      mode: "add",
      photo: { name: photo.name, recognition: photo.recognition ?? { cards: [], firstEdition: false } },
    });
  };

  return (
    <DialogContent
      width="xl"
      title={t("scan.title")}
      description={t("scan.description", { dir })}
      footer={
        withoutCard.length > 0 ? (
          <Button
            variant="text"
            className="mr-auto"
            onClick={() => withoutCard.forEach((p) => settle.mutate(p.name))}
          >
            <X aria-hidden className="size-4" />
            {t("scan.dismissWithoutCard", { count: withoutCard.length })}
          </Button>
        ) : undefined
      }
    >
      <ul className="flex flex-col divide-y divide-border">
        {photos.map((photo) => (
          <li key={photo.name} className="flex items-center gap-3 py-3">
            <Row
              photo={photo}
              onAdd={() => add(photo)}
              onDismiss={() => settle.mutate(photo.name)}
              onRetry={() => retry.mutate(photo.name)}
            />
          </li>
        ))}
      </ul>
    </DialogContent>
  );
}

function Row({
  photo,
  onAdd,
  onDismiss,
  onRetry,
}: {
  photo: ScanPhoto;
  onAdd: () => void;
  onDismiss: () => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const [card, ...others] = photo.recognition?.cards ?? [];
  const dismiss = (
    <Button variant="text" size="sm" onClick={onDismiss}>
      {t("scan.dismiss")}
    </Button>
  );

  if (photo.status === "READING") {
    return (
      <>
        <LoaderCircle aria-hidden className="size-5 shrink-0 animate-spin text-fg-secondary" />
        <Label name={photo.name} detail={t("scan.reading")} />
      </>
    );
  }
  if (photo.status === "FAILED" || !card) {
    return (
      <>
        <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning" />
        <Label name={photo.name} detail={photo.error ? t(`errors.${photo.error}`) : t("scan.noCard")} />
        <Button variant="text" size="sm" onClick={onRetry}>
          <RotateCw aria-hidden className="size-4" />
          {t("scan.retry")}
        </Button>
        {photo.status !== "FAILED" && (
          <Button variant="text" size="sm" onClick={onAdd}>
            {t("scan.addByHand")}
          </Button>
        )}
        {dismiss}
      </>
    );
  }
  return (
    <>
      <CardThumb passcode={card.passcode} name={card.name} frame={null} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body-strong">{card.name}</span>
        <span className="flex flex-wrap items-center gap-x-2 text-caption text-fg-secondary">
          <ScanText aria-hidden className="size-3.5" />
          {[
            t(
              card.foundBy === "CODE"
                ? "scan.byCode"
                : card.foundBy === "NAME"
                  ? "scan.byName"
                  : "scan.byPasscode",
            ),
            card.set ? `${card.set}${card.number ? `-${card.number}` : ""}` : t("scan.setToChoose"),
            card.language,
            photo.recognition?.firstEdition ? t("scan.firstEdition") : null,
            others.length > 0 ? t("scan.others", { count: others.length }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <span className="truncate font-mono text-caption text-fg-secondary">{photo.name}</span>
      </div>
      <Button size="sm" onClick={onAdd}>
        <Plus aria-hidden className="size-4" />
        {t("scan.add")}
      </Button>
      {dismiss}
    </>
  );
}

function Label({ name, detail }: { name: string; detail: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <span className="truncate font-mono text-body">{name}</span>
      <span className="text-caption text-fg-secondary">{detail}</span>
    </div>
  );
}
