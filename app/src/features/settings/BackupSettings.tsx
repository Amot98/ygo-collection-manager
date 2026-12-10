import { CloudUpload, FileUp, FolderInput, FolderSync, PowerOff, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { notifySuccess } from "@/api/notify";
import { useBackupNow, useBackupStatus, useImportCorrections, useSetBackupDir } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { pickFileToOpen, pickFolder } from "@/lib/files";
import { useFormat } from "@/lib/format";

/**
 * Paramètres › Sauvegarde › Sauvegarde automatique: the core writes the collection as CSV into a
 * chosen folder whenever it changes (a synced folder puts it online), plus a dated copy a day, and
 * the user's corrections to reference data as `ygo-corrections.json`, which « Restaurer les
 * corrections » reads back.
 */
export function BackupSettings() {
  const { t } = useTranslation();
  const format = useFormat();
  const status = useBackupStatus().data;
  const setDir = useSetBackupDir();
  const backupNow = useBackupNow();
  const importCorrections = useImportCorrections();
  const dir = status?.dir ?? null;

  const restoreCorrections = async () => {
    const path = await pickFileToOpen(
      [{ name: t("backup.correctionsFiles"), extensions: ["json"] }],
      "G:/Mon Drive/ygo/ygo-corrections.json",
      dir ?? undefined,
    );
    if (!path) return;
    importCorrections.mutate(path, {
      onSuccess: (outcome) =>
        notifySuccess(t("backup.correctionsRestored"), {
          description: [
            t("backup.correctionsCounts", {
              printings: outcome.printings,
              rarities: outcome.priceRarities,
              products: outcome.removedProducts,
            }),
            outcome.skipped > 0 ? t("backup.correctionsSkipped", { count: outcome.skipped }) : null,
          ]
            .filter(Boolean)
            .join(" · "),
        }),
    });
  };
  const restoreButton = (
    <Button variant="text" loading={importCorrections.isPending} onClick={() => void restoreCorrections()}>
      <FileUp aria-hidden className="size-4" />
      {t("backup.restoreCorrections")}
    </Button>
  );

  const choose = async () => {
    const picked = await pickFolder("G:/Mon Drive/ygo");
    if (!picked) return;
    setDir.mutate(picked, { onSuccess: () => notifySuccess(t("backup.enabled")) });
  };

  return (
    <section
      aria-labelledby="backup"
      className="flex flex-col gap-4 rounded-md border border-border bg-paper p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 id="backup" className="text-h3 font-semibold">
          {t("backup.title")}
        </h2>
        <p className="text-body text-fg-secondary">{t("backup.hint")}</p>
      </div>

      {dir ? (
        <>
          <dl className="flex flex-col gap-1">
            <div className="flex flex-wrap gap-2">
              <dt className="text-body-strong">{t("backup.folder")}</dt>
              <dd className="font-mono text-code break-all">{dir}</dd>
            </div>
            <div className="flex flex-wrap gap-2">
              <dt className="text-body-strong">{t("backup.last")}</dt>
              <dd className="text-body text-fg-secondary tabular-nums">
                {status?.lastBackupAt
                  ? t("backup.lastValue", {
                      date: format.dateTime(status.lastBackupAt),
                      rows: format.number(status.rows ?? 0),
                    })
                  : t("backup.never")}
              </dd>
            </div>
          </dl>
          {status?.failedAt ? (
            <Alert
              tone="error"
              icon={<TriangleAlert aria-hidden className="size-4 text-error" />}
              title={t("backup.failed", { date: format.dateTime(status.failedAt) })}
            >
              {t("backup.failedBody")}
            </Alert>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outlined"
              loading={backupNow.isPending}
              onClick={() =>
                backupNow.mutate(undefined, { onSuccess: () => notifySuccess(t("backup.done")) })
              }
            >
              <CloudUpload aria-hidden className="size-4" />
              {t("backup.now")}
            </Button>
            <Button variant="text" loading={setDir.isPending} onClick={() => void choose()}>
              <FolderInput aria-hidden className="size-4" />
              {t("backup.change")}
            </Button>
            <Button
              variant="text"
              onClick={() => setDir.mutate(null, { onSuccess: () => notifySuccess(t("backup.disabled")) })}
            >
              <PowerOff aria-hidden className="size-4" />
              {t("backup.disable")}
            </Button>
            {restoreButton}
          </div>
          <p className="text-caption text-fg-secondary">{t("backup.restore")}</p>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button loading={setDir.isPending} onClick={() => void choose()}>
            <FolderSync aria-hidden className="size-4" />
            {t("backup.choose")}
          </Button>
          {restoreButton}
        </div>
      )}
    </section>
  );
}
