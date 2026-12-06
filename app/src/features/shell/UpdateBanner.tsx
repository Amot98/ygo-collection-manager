import { ArrowUpCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCore } from "@/api/CoreProvider";
import { useAvailableUpdate, useInstallUpdate, useSettings } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Alert, Progress } from "@/components/ui/misc";
import { NoteBlocks } from "@/features/settings/ReleaseNotes";
import { updateNotes } from "@/features/settings/notes";

/**
 * « ygo 1.1.0 est disponible » (D8), on every screen once the check found one: install now,
 * with the download's progress, or later (hidden until the next launch). Nothing installs on its
 * own.
 */
export function UpdateBanner() {
  const { t, i18n } = useTranslation();
  const core = useCore();
  const settings = useSettings().data;
  const update = useAvailableUpdate(Boolean(settings?.checkUpdates)).data;
  const install = useInstallUpdate();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [percent, setPercent] = useState<number | null>(null);

  useEffect(() => {
    if (!install.isPending) return;
    let stop: (() => void) | undefined;
    void core
      .onUpdateProgress(({ downloaded, total }) =>
        setPercent(total ? Math.round((downloaded / total) * 100) : null),
      )
      .then((unlisten) => (stop = unlisten));
    return () => stop?.();
  }, [core, install.isPending]);

  if (!update || dismissed === update.version) return null;
  // Success means the installer is running: ygo is about to close (Windows) or restart.
  const busy = install.isPending || install.isSuccess;
  const done = percent === 100 || install.isSuccess;
  return (
    <Alert
      tone="accent"
      className="mb-4"
      icon={<ArrowUpCircle aria-hidden className="size-4 text-accent-text" />}
      title={t("update.available", { version: update.version })}
      action={
        <div className="flex items-center gap-2">
          {!busy && (
            <Button size="sm" variant="text" onClick={() => setDismissed(update.version)}>
              {t("update.later")}
            </Button>
          )}
          <Button size="sm" loading={busy} onClick={() => install.mutate()}>
            {busy
              ? done
                ? t("update.installing")
                : t("update.downloading", { percent: percent ?? 0 })
              : t("update.install")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <p>{t("update.current", { current: update.currentVersion })}</p>
        {update.notes && <NoteBlocks blocks={updateNotes(update.notes, i18n.language)} />}
        {busy && <Progress value={percent ?? 0} label={t("update.install")} />}
      </div>
    </Alert>
  );
}
