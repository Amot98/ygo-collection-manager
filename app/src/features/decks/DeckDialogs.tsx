import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { NAME_MAX } from "@/features/decks/useDeckActions";

/** « Supprimer « {nom} » ? » — the collection is never touched. */
export function DeleteDeckDialog({
  name,
  open,
  onOpenChange,
  onConfirm,
  pending,
}: {
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  pending?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("decks.deleteDialog.title", { name })}
      confirmLabel={t("decks.deleteDialog.confirm")}
      onConfirm={onConfirm}
      pending={pending}
    >
      <p>{t("decks.deleteDialog.body")}</p>
    </ConfirmDialog>
  );
}

/** Renaming a deck from the list, without opening it. */
export function RenameDeckDialog({
  name,
  open,
  onOpenChange,
  onRename,
  pending,
}: {
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRename: (name: string) => void;
  pending?: boolean;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(name);
  const trimmed = value.trim();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setValue(name);
        onOpenChange(next);
      }}
    >
      <DialogContent
        title={t("decks.builder.rename")}
        width="sm"
        footer={
          <>
            <Button variant="text" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              form="rename-deck"
              loading={pending}
              disabled={!trimmed || trimmed === name}
            >
              {t("decks.rename")}
            </Button>
          </>
        }
      >
        <form
          id="rename-deck"
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmed && trimmed !== name) onRename(trimmed);
          }}
        >
          <Field
            label={t("decks.builder.nameLabel")}
            required
            error={trimmed ? null : t("decks.builder.nameRequired")}
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={value}
                maxLength={NAME_MAX}
                autoFocus
                onChange={(e) => setValue(e.target.value)}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** « Enregistrer les modifications ? » when leaving a deck, or closing the window, with changes. */
export function LeaveDeckDialog({
  name,
  open,
  onCancel,
  onDiscard,
  onSave,
  saving,
}: {
  name: string;
  open: boolean;
  onCancel: () => void;
  onDiscard: () => void;
  onSave: () => void;
  saving?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent
        title={t("decks.leave.title")}
        width="sm"
        footer={
          <>
            <Button variant="dangerText" onClick={onDiscard} className="mr-auto">
              {t("decks.leave.discard")}
            </Button>
            <Button variant="text" onClick={onCancel}>
              {t("common.cancel")}
            </Button>
            <Button onClick={onSave} loading={saving}>
              {t("decks.leave.save")}
            </Button>
          </>
        }
      >
        <p className="text-body text-fg-secondary">{t("decks.leave.body", { name })}</p>
      </DialogContent>
    </Dialog>
  );
}
