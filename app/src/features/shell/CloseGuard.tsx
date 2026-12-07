import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isRunning, useCancelImport, useImportJobs } from "@/api/queries";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { LeaveDeckDialog } from "@/features/decks/DeckDialogs";
import { useDeckSession } from "@/features/decks/session";
import { closeWindow, onCloseRequest } from "@/lib/window";

/**
 * Closing the window quits ygo; with a deck's changes unsaved, or while an import runs, it asks
 * first (the deck first: saving it is the quicker answer).
 * Quitting anyway stops a Database import cleanly — what it imported is kept and « Relancer »
 * resumes — and a price import is left to its transaction, which keeps the previous prices.
 */
export function CloseGuard() {
  const { t } = useTranslation();
  const jobs = useImportJobs();
  const cancel = useCancelImport();
  const { openDeck } = useDeckSession();
  const [asking, setAsking] = useState(false);
  const [askingDeck, setAskingDeck] = useState(false);
  const [savingDeck, setSavingDeck] = useState(false);
  const running = (jobs.data ?? []).filter(isRunning);
  // The guard is registered once; it reads the latest jobs and deck through refs.
  const runningRef = useRef(running);
  const deckRef = useRef(openDeck);
  useEffect(() => {
    runningRef.current = running;
    deckRef.current = openDeck;
  });

  /** After the deck question: the imports' question, or closing. */
  const next = () => {
    if (runningRef.current.length > 0) setAsking(true);
    else closeWindow();
  };

  useEffect(
    () =>
      onCloseRequest(() => {
        if (deckRef.current?.dirty) {
          setAskingDeck(true);
          return false;
        }
        if (runningRef.current.length === 0) return true;
        setAsking(true);
        return false;
      }),
    [],
  );

  const quit = async () => {
    for (const job of runningRef.current.filter((j) => j.kind === "DATABASE")) {
      await cancel.mutateAsync(job.id).catch(() => undefined);
    }
    setAsking(false);
    closeWindow();
  };

  return (
    <>
      <LeaveDeckDialog
        name={openDeck?.name ?? ""}
        open={askingDeck}
        saving={savingDeck}
        onCancel={() => setAskingDeck(false)}
        onDiscard={() => {
          openDeck?.discard();
          setAskingDeck(false);
          next();
        }}
        onSave={() => {
          setSavingDeck(true);
          void (openDeck?.save() ?? Promise.resolve(true)).then((saved) => {
            setSavingDeck(false);
            setAskingDeck(false);
            if (saved) next();
          });
        }}
      />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("closeGuard.title")}
        confirmLabel={t("closeGuard.quit")}
        cancelLabel={t("closeGuard.stay")}
        tone="danger"
        pending={cancel.isPending}
        onConfirm={() => void quit()}
      >
        <p>{t("closeGuard.body", { count: running.length })}</p>
        <p className="text-caption">{t("closeGuard.kept")}</p>
      </ConfirmDialog>
    </>
  );
}
