import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isRunning, useCancelImport, useImportJobs } from "@/api/queries";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { closeWindow, onCloseRequest } from "@/lib/window";

/**
 * Closing the window quits ygo; while an import runs, it asks first.
 * Quitting anyway stops a catalogue import cleanly — what it imported is kept and « Relancer »
 * resumes — and a price import is left to its transaction, which keeps the previous prices.
 */
export function CloseGuard() {
  const { t } = useTranslation();
  const jobs = useImportJobs();
  const cancel = useCancelImport();
  const [asking, setAsking] = useState(false);
  const running = (jobs.data ?? []).filter(isRunning);
  // The guard is registered once; it reads the latest jobs through a ref.
  const runningRef = useRef(running);
  useEffect(() => {
    runningRef.current = running;
  });

  useEffect(
    () =>
      onCloseRequest(() => {
        if (runningRef.current.length === 0) return true;
        setAsking(true);
        return false;
      }),
    [],
  );

  const quit = async () => {
    for (const job of runningRef.current.filter((j) => j.kind === "CATALOGUE")) {
      await cancel.mutateAsync(job.id).catch(() => undefined);
    }
    setAsking(false);
    closeWindow();
  };

  return (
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
  );
}
