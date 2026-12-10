import { FileDown, FileUp, FolderOpen, HardDrive, Info } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ImportMode } from "@/bindings";
import { notifySuccess } from "@/api/notify";
import {
  useAppInfo,
  useCollectionSummary,
  useExportCsv,
  useImportCsv,
  useOpenDataDir,
  useUndo,
} from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { CsvImportError } from "@/features/collection/CsvImportError";
import { BackupSettings } from "@/features/settings/BackupSettings";
import { ScanFolderSettings } from "@/features/settings/ScanFolderSettings";
import { pickFileToOpen, pickFileToSave } from "@/lib/files";
import { useFormat } from "@/lib/format";

/** Paramètres › Collection: CSV in and out, the automatic backup, and where the data lives. */
export function CollectionSettings() {
  const { t } = useTranslation();
  const format = useFormat();
  const summary = useCollectionSummary().data;
  const info = useAppInfo().data;
  const importCsv = useImportCsv({ silent: true });
  const exportCsv = useExportCsv();
  const undo = useUndo();
  const openDataDir = useOpenDataDir();
  const [mode, setMode] = useState<ImportMode>("merge");
  const csv = [{ name: t("collectionSettings.csvFiles"), extensions: ["csv"] }];

  const startImport = async () => {
    const path = await pickFileToOpen(csv, "C:/collection.csv");
    if (!path) return;
    importCsv.mutate(
      { path, mode },
      {
        onSuccess: (outcome) =>
          notifySuccess(
            t("collectionSettings.imported", {
              rows: format.number(outcome.rows),
              copies: format.number(outcome.copies),
            }),
            {
              action: outcome.changeId
                ? { label: t("toasts.undo"), onClick: () => undo.mutate() }
                : undefined,
            },
          ),
      },
    );
  };
  const startExport = async () => {
    const path = await pickFileToSave(csv, t("collectionSettings.defaultName"));
    if (!path) return;
    exportCsv.mutate(path, {
      onSuccess: (outcome) =>
        notifySuccess(t("collectionSettings.exported", { rows: format.number(outcome.rows) })),
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="csv-import"
        className="flex flex-col gap-4 rounded-md border border-border bg-paper p-5"
      >
        <div className="flex flex-col gap-1">
          <h2 id="csv-import" className="text-h3 font-semibold">
            {t("collectionSettings.importTitle")}
          </h2>
          <p className="text-body text-fg-secondary">
            {mode === "merge" ? t("collectionSettings.importHint") : t("collectionSettings.replaceHint")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <SegmentedGroup<ImportMode>
            label={t("collectionSettings.mode")}
            value={mode}
            onValueChange={setMode}
            options={[
              { value: "merge", label: t("collectionSettings.merge") },
              { value: "replace", label: t("collectionSettings.replace") },
            ]}
          />
          <Button onClick={() => void startImport()} loading={importCsv.isPending}>
            <FileUp aria-hidden className="size-4" />
            {importCsv.isPending ? t("collectionSettings.importing") : t("collectionSettings.choose")}
          </Button>
        </div>
        {importCsv.error ? <CsvImportError error={importCsv.error} /> : null}
        <Alert
          tone="info"
          icon={<Info aria-hidden className="size-4 text-info" />}
          title={t("collectionSettings.format")}
        >
          {t("collectionSettings.formatBody")}
        </Alert>
      </section>

      <section
        aria-labelledby="csv-export"
        className="flex items-center justify-between gap-4 rounded-md border border-border bg-paper p-5"
      >
        <div className="flex flex-col gap-1">
          <h2 id="csv-export" className="text-h3 font-semibold">
            {t("collectionSettings.exportTitle")}
          </h2>
          <p className="text-body text-fg-secondary">
            {t("collectionSettings.exportHint", { count: summary?.totalCards ?? 0 })}
          </p>
        </div>
        <Button variant="outlined" onClick={() => void startExport()} loading={exportCsv.isPending}>
          <FileDown aria-hidden className="size-4" />
          {exportCsv.isPending ? t("collectionSettings.exporting") : t("collectionSettings.exportButton")}
        </Button>
      </section>

      <BackupSettings />

      <ScanFolderSettings />

      <Alert
        tone="success"
        icon={<HardDrive aria-hidden className="size-4 text-success" />}
        title={t("collectionSettings.local")}
        action={
          <Button variant="text" size="sm" onClick={() => openDataDir.mutate()}>
            <FolderOpen aria-hidden className="size-4" />
            {t("settings.openDataDir")}
          </Button>
        }
      >
        <span className="font-mono text-code">
          {t("collectionSettings.localBody", { dir: info?.dataDir ?? "~/.ygo" })}
        </span>
      </Alert>
    </div>
  );
}
