import { CloudUpload, FolderInput, FolderSync, PowerOff, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { notifySuccess } from "@/api/notify";
import { useBackupNow, useBackupStatus, useSetBackupDir } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { pickFolder } from "@/lib/files";
import { useFormat } from "@/lib/format";

/**
 * Paramètres › Collection › Sauvegarde automatique: the core writes the collection as CSV into a
 * chosen folder whenever it changes (a synced folder puts it online), plus a dated copy a day.
 */
export function BackupSettings() {
  const { t } = useTranslation();
  const format = useFormat();
  const status = useBackupStatus().data;
  const setDir = useSetBackupDir();
  const backupNow = useBackupNow();
  const dir = status?.dir ?? null;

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
          </div>
          <p className="text-caption text-fg-secondary">{t("backup.restore")}</p>
        </>
      ) : (
        <div>
          <Button loading={setDir.isPending} onClick={() => void choose()}>
            <FolderSync aria-hidden className="size-4" />
            {t("backup.choose")}
          </Button>
        </div>
      )}
    </section>
  );
}
