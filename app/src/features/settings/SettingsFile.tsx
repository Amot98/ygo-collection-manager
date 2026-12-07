import { useNavigate } from "@tanstack/react-router";
import { FileDown, FileUp, FolderX, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toCoreError } from "@/api/core";
import { errorText, notifySuccess } from "@/api/notify";
import { useExportSettings, useImportSettings } from "@/api/queries";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { pickFileToOpen, pickFileToSave } from "@/lib/files";

/**
 * Paramètres › Préférences › Fichier de paramètres: the languages, mode, themes, saved filters,
 * update check and backup folder as a JSON file, and that file read back — which replaces them,
 * after a confirmation (`crates/ygo-core/src/settings_file.rs`).
 */
export function SettingsFile() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const exportSettings = useExportSettings();
  const importSettings = useImportSettings({ silent: true });
  const [picked, setPicked] = useState<string | null>(null);
  const [missingDir, setMissingDir] = useState<string | null>(null);
  const json = [{ name: t("settingsFile.jsonFiles"), extensions: ["json"] }];

  const startExport = async () => {
    const path = await pickFileToSave(json, t("settingsFile.defaultName"));
    if (!path) return;
    exportSettings.mutate(path, {
      onSuccess: (outcome) =>
        notifySuccess(t("settingsFile.exported"), {
          description: t("settingsFile.counts", { themes: outcome.themes, filters: outcome.savedFilters }),
        }),
    });
  };

  const chooseImport = async () => {
    const path = await pickFileToOpen(json, "C:/ygo-settings.json");
    if (!path) return;
    importSettings.reset();
    setPicked(path);
  };

  const confirmImport = (path: string) =>
    importSettings.mutate(path, {
      onSuccess: (outcome) => {
        setMissingDir(outcome.backupDirMissing);
        notifySuccess(t("settingsFile.imported"), {
          description: t("settingsFile.counts", { themes: outcome.themes, filters: outcome.savedFilters }),
        });
      },
      onSettled: () => setPicked(null),
    });

  const error = importSettings.error ? toCoreError(importSettings.error) : null;
  const tooNew = error?.fields.some((f) => f.path === "version" && f.code === "too_new");

  return (
    <section
      aria-labelledby="settings-file"
      className="flex flex-col gap-4 rounded-md border border-border bg-paper p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 id="settings-file" className="text-h3 font-semibold">
          {t("settingsFile.title")}
        </h2>
        <p className="text-body text-fg-secondary">{t("settingsFile.hint")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outlined" loading={exportSettings.isPending} onClick={() => void startExport()}>
          <FileDown aria-hidden className="size-4" />
          {t("settingsFile.export")}
        </Button>
        <Button variant="outlined" loading={importSettings.isPending} onClick={() => void chooseImport()}>
          <FileUp aria-hidden className="size-4" />
          {t("settingsFile.import")}
        </Button>
      </div>

      {error ? (
        <Alert
          tone="error"
          icon={<TriangleAlert aria-hidden className="size-4 text-error" />}
          title={t("settingsFile.failed")}
        >
          {tooNew ? t("settingsFile.tooNew") : errorText(error)}
        </Alert>
      ) : null}
      {missingDir ? (
        <Alert
          tone="warning"
          icon={<FolderX aria-hidden className="size-4 text-warning" />}
          title={t("settingsFile.backupOff")}
          action={
            <Button
              variant="text"
              size="sm"
              onClick={() => void navigate({ to: "/settings/$tab", params: { tab: "collection" } })}
            >
              {t("settingsFile.chooseBackup")}
            </Button>
          }
        >
          <span className="break-all">{t("settingsFile.backupMissing", { dir: missingDir })}</span>
        </Alert>
      ) : null}

      <ConfirmDialog
        open={picked !== null}
        onOpenChange={(open) => !open && !importSettings.isPending && setPicked(null)}
        title={t("settingsFile.confirmTitle")}
        confirmLabel={t("settingsFile.confirm")}
        pending={importSettings.isPending}
        onConfirm={() => picked && confirmImport(picked)}
      >
        <p className="font-mono text-code break-all">{picked?.split(/[\\/]/).pop()}</p>
        <p>{t("settingsFile.confirmBody")}</p>
      </ConfirmDialog>
    </section>
  );
}
