import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/** A confirmation that must be answered (deleting, replacing). Échap cancels. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  pending = false,
  tone = "danger",
  emphasis = "confirm",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  /** « Annuler » unless said otherwise. */
  cancelLabel?: string;
  onConfirm: () => void;
  pending?: boolean;
  tone?: "danger" | "primary";
  /** Which answer is the main button: `cancel` when staying is the safe, expected answer
   * (« Continuer l'édition »), the confirmation then shown as a text button. */
  emphasis?: "confirm" | "cancel";
}) {
  const { t } = useTranslation();
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="fixed inset-0 z-40 bg-backdrop" />
        <AlertDialogPrimitive.Content className="fixed top-1/2 left-1/2 z-50 flex w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-lg border border-border bg-surface-elevated p-6 shadow-e3">
          <AlertDialogPrimitive.Title className="font-display text-h2">{title}</AlertDialogPrimitive.Title>
          <AlertDialogPrimitive.Description asChild>
            <div className="flex flex-col gap-3 text-body text-fg-secondary">{children}</div>
          </AlertDialogPrimitive.Description>
          <div className="flex justify-end gap-2">
            <AlertDialogPrimitive.Cancel asChild>
              <Button variant={emphasis === "cancel" ? "contained" : "text"}>
                {cancelLabel ?? t("common.cancel")}
              </Button>
            </AlertDialogPrimitive.Cancel>
            <Button
              variant={
                emphasis === "cancel"
                  ? tone === "danger"
                    ? "dangerText"
                    : "text"
                  : tone === "danger"
                    ? "dangerSolid"
                    : "contained"
              }
              loading={pending}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
