import { FolderOpen, HardDrive } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAppInfo, useOpenDataDir } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";

/** Where the data lives (`~/.ygo`), kept after uninstalling, with « Ouvrir le dossier ». */
export function DataLocation() {
  const { t } = useTranslation();
  const info = useAppInfo().data;
  const openDataDir = useOpenDataDir();

  return (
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
  );
}
