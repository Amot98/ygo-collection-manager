import * as RadioGroup from "@radix-ui/react-radio-group";
import { ClipboardCopy, Download } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { notifyFailure, notifySuccess } from "@/api/notify";
import { useFetchDeck, useFetchDeckCards, useSettings, useWriteDeckFile } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/misc";
import { fileNameOf, missingCsv, toTextList, toYdk, toYdke } from "@/features/decks/formats";
import { allCopies, type CardMap, type DeckLists } from "@/features/decks/rules";
import { useDeckSession, type ExportFormat } from "@/features/decks/session";
import { pickFileToSave } from "@/lib/files";

const FORMATS: readonly ExportFormat[] = ["ydk", "ydke", "text", "csv"];
const EXTENSION: Record<ExportFormat, string> = { ydk: "ydk", ydke: "txt", text: "txt", csv: "csv" };

/** « Exporter »: a .ydk, a ydke:// link, a text list or the shopping list, copied or saved. */
export function ExportDeckDialog() {
  const { exportTarget, setExportTarget } = useDeckSession();
  return (
    <Dialog open={exportTarget !== null} onOpenChange={(open) => !open && setExportTarget(null)}>
      {exportTarget && <ExportDeckForm key={JSON.stringify(exportTarget)} />}
    </Dialog>
  );
}

function ExportDeckForm() {
  const { t } = useTranslation();
  const { exportTarget } = useDeckSession();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const fetchDeck = useFetchDeck();
  const fetchCards = useFetchDeckCards();
  const write = useWriteDeckFile();
  const id = useId();
  const [format, setFormat] = useState<ExportFormat>(exportTarget?.format ?? "ydk");
  const [includeSide, setIncludeSide] = useState(true);
  const [deck, setDeck] = useState<{ name: string; lists: DeckLists; cards: CardMap } | null>(null);

  useEffect(() => {
    if (!exportTarget) return;
    let cancelled = false;
    void (async () => {
      const source =
        "id" in exportTarget
          ? await fetchDeck(exportTarget.id).then((d) => ({
              name: d.name,
              lists: { main: d.main, extra: d.extra, side: d.side },
            }))
          : { name: exportTarget.name, lists: exportTarget.lists };
      const cards = new Map(
        (await fetchCards(allCopies(source.lists).slice(0, 500), lang)).map((c) => [c.card.passcode, c]),
      );
      if (!cancelled) setDeck({ ...source, cards });
    })().catch(() => !cancelled && notifyFailure(t("errors.INTERNAL")));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const content = !deck
    ? ""
    : format === "ydk"
      ? toYdk(deck.lists, includeSide)
      : format === "ydke"
        ? toYdke(deck.lists, includeSide)
        : format === "text"
          ? toTextList(
              deck.lists,
              deck.cards,
              {
                main: t("decks.zoneShort.main"),
                extra: t("decks.zoneShort.extra"),
                side: t("decks.zoneShort.side"),
              },
              includeSide,
            )
          : missingCsv(deck.lists, deck.cards, t("decks.ownershipCheck.csvHeader").split(";"));

  const copy = () =>
    void navigator.clipboard
      .writeText(content)
      .then(() => notifySuccess(t("decks.toast.copied")))
      .catch(() => notifyFailure(t("errors.INTERNAL")));
  const download = async () => {
    if (!deck) return;
    const path = await pickFileToSave(
      [{ name: t(`decks.exportDialog.formats.${format}`), extensions: [EXTENSION[format]] }],
      fileNameOf(deck.name, EXTENSION[format]),
    );
    if (!path) return;
    write.mutate(
      { path, text: content },
      { onSuccess: () => notifySuccess(t("decks.toast.fileSaved"), { description: path }) },
    );
  };

  return (
    <DialogContent
      title={t("decks.exportDialog.title", { name: deck?.name ?? "" })}
      className="max-w-dialog-deck-export"
      footer={
        <>
          <Button variant="outlined" onClick={copy} disabled={!deck}>
            <ClipboardCopy aria-hidden className="size-4" />
            {t("decks.exportDialog.copy")}
          </Button>
          <Button onClick={() => void download()} disabled={!deck} loading={write.isPending}>
            <Download aria-hidden className="size-4" />
            {t("decks.exportDialog.download")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-1">
        <span id={`${id}-format`} className="text-body-strong">
          {t("decks.exportDialog.format")}
        </span>
        <RadioGroup.Root
          aria-labelledby={`${id}-format`}
          value={format}
          onValueChange={(value) => setFormat(value as ExportFormat)}
          className="grid grid-cols-2 gap-2"
        >
          {FORMATS.map((value) => (
            <RadioGroup.Item
              key={value}
              value={value}
              aria-labelledby={`${id}-${value}`}
              aria-describedby={`${id}-${value}-hint`}
              className="group flex items-start gap-2 rounded-md border border-border bg-surface p-3 text-left hover:bg-surface-hover data-[state=checked]:border-border-active data-[state=checked]:bg-primary/8"
            >
              <span
                aria-hidden
                className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-border-active group-data-[state=checked]:border-primary"
              >
                <RadioGroup.Indicator className="size-2 rounded-full bg-primary" />
              </span>
              <span className="flex flex-col gap-0.5">
                <span id={`${id}-${value}`} className="text-body-strong">
                  {t(`decks.exportDialog.formats.${value}`)}
                </span>
                <span id={`${id}-${value}-hint`} className="text-caption text-fg-secondary">
                  {t(`decks.exportDialog.hints.${value}`)}
                </span>
              </span>
            </RadioGroup.Item>
          ))}
        </RadioGroup.Root>
        {format !== "csv" && (
          <label className="flex items-center gap-2 text-body">
            <Checkbox checked={includeSide} onCheckedChange={(v) => setIncludeSide(v === true)} />
            {t("decks.exportDialog.includeSide")}
          </label>
        )}
        <div className="flex flex-col gap-1">
          <span id={`${id}-preview`} className="text-caption font-semibold text-fg-secondary">
            {t("decks.exportDialog.preview")}
          </span>
          {deck ? (
            <textarea
              readOnly
              aria-labelledby={`${id}-preview`}
              value={content}
              rows={8}
              className="w-full resize-none rounded-md border border-border bg-surface-sunken p-2 font-mono text-caption text-fg"
            />
          ) : (
            <Skeleton className="h-40" />
          )}
        </div>
      </div>
    </DialogContent>
  );
}
