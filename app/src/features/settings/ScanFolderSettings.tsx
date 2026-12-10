import { FolderInput, PowerOff, Smartphone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { notifySuccess } from "@/api/notify";
import { useScanInbox, useSetScanDir } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { pickFolder } from "@/lib/files";
import { phoneName } from "@/features/settings/phoneName";

/**
 * Paramètres › Collection › Dossier de numérisation (D22): a folder whose new photos are read and
 * wait in « Photos à valider ». The camera folder Windows mirrors from a linked phone is proposed.
 */
export function ScanFolderSettings() {
  const { t } = useTranslation();
  const inbox = useScanInbox().data;
  const setDir = useSetScanDir();
  const dir = inbox?.dir ?? null;
  const suggested = inbox?.suggestedDir ?? null;

  const apply = (folder: string | null) =>
    setDir.mutate(folder, {
      onSuccess: () => notifySuccess(folder ? t("scanFolder.enabled") : t("scanFolder.disabled")),
    });
  const choose = async () => {
    const picked = await pickFolder(suggested ?? "C:/Users/demo/Pictures/Cartes");
    if (picked) apply(picked);
  };

  return (
    <section
      aria-labelledby="scan-folder"
      className="flex flex-col gap-4 rounded-md border border-border bg-paper p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 id="scan-folder" className="text-h3 font-semibold">
          {t("scanFolder.title")}
        </h2>
        <p className="text-body text-fg-secondary">{t("scanFolder.hint")}</p>
      </div>
      {dir ? (
        <>
          <dl className="flex flex-wrap gap-2">
            <dt className="text-body-strong">{t("scanFolder.folder")}</dt>
            <dd className="font-mono text-code break-all">{dir}</dd>
          </dl>
          <p className="text-caption text-fg-secondary">{t("scanFolder.howItWorks")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="text" loading={setDir.isPending} onClick={() => void choose()}>
              <FolderInput aria-hidden className="size-4" />
              {t("scanFolder.change")}
            </Button>
            <Button variant="text" onClick={() => apply(null)}>
              <PowerOff aria-hidden className="size-4" />
              {t("scanFolder.disable")}
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {suggested && (
            <Button loading={setDir.isPending} onClick={() => apply(suggested)}>
              <Smartphone aria-hidden className="size-4" />
              {t("scanFolder.usePhone", { phone: phoneName(suggested) })}
            </Button>
          )}
          <Button
            variant={suggested ? "outlined" : "contained"}
            loading={setDir.isPending && !suggested}
            onClick={() => void choose()}
          >
            <FolderInput aria-hidden className="size-4" />
            {t("scanFolder.choose")}
          </Button>
        </div>
      )}
    </section>
  );
}
