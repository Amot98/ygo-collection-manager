import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toCoreError } from "@/api/core";
import { notifyError, notifySuccess } from "@/api/notify";
import { useSaveTheme, useThemeLibrary } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { themeNameError } from "@/features/settings/themes/input";
import { ThemeNameField } from "@/features/settings/themes/ThemeNameField";
import { takenNames, type ThemeEntry } from "@/theme/themes";

/** « Renommer »: one field, the editor's rules; the colours are left as they are. */
export function RenameThemeDialog({ theme, onClose }: { theme: ThemeEntry | null; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={theme !== null} onOpenChange={(open) => !open && onClose()}>
      {theme && (
        <DialogContent title={t("themes.renameTitle", { name: theme.name })} width="sm">
          <RenameForm key={theme.id} theme={theme} onClose={onClose} />
        </DialogContent>
      )}
    </Dialog>
  );
}

function RenameForm({ theme, onClose }: { theme: ThemeEntry; onClose: () => void }) {
  const { t } = useTranslation();
  const save = useSaveTheme();
  const library = useThemeLibrary();
  const [name, setName] = useState(theme.name);
  const [touched, setTouched] = useState(false);
  const [serverTaken, setServerTaken] = useState<string | null>(null);
  const error = themeNameError(name, takenNames(library.data, theme.id), serverTaken);

  const submit = () => {
    setTouched(true);
    if (error) return;
    save.mutate(
      { id: theme.id, theme: { name, seeds: theme.seeds, overrides: theme.overrides } },
      {
        onSuccess: (saved) => {
          notifySuccess(t("themes.renamed", { name: saved.name }));
          onClose();
        },
        onError: (failure) => {
          const core = toCoreError(failure);
          if (core.fields.some((f) => f.path === "name" && f.code === "taken")) setServerTaken(name.trim());
          else notifyError(failure);
        },
      },
    );
  };

  return (
    <form
      className="flex flex-col gap-4 pb-1"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <ThemeNameField
        value={name}
        onChange={setName}
        error={touched || serverTaken ? error : null}
        autoFocus
      />
      <div className="flex justify-end gap-2">
        <Button variant="text" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" loading={save.isPending}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}
