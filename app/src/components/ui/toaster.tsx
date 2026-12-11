import { Toaster as Sonner } from "sonner";
import { useTranslation } from "react-i18next";

/** Toasts take the theme's surfaces and status colours; Sonner handles the live region. */
export function Toaster() {
  const { t } = useTranslation();
  return (
    <Sonner
      position="bottom-left"
      closeButton
      toastOptions={{
        closeButtonAriaLabel: t("common.close"),
        classNames: {
          toast: "!bg-surface-elevated !border-border !text-fg !shadow-e2 !rounded-md !font-sans",
          title: "!text-body-strong",
          description: "!text-caption !text-fg-secondary",
          success: "[&_[data-icon]]:!text-success",
          error: "[&_[data-icon]]:!text-error",
          actionButton: "!bg-primary/15 !text-primary-text !font-semibold",
          cancelButton: "!bg-primary/15 !text-primary-text !font-semibold",
          closeButton: "!bg-surface-elevated !border-border !text-fg-secondary",
        },
      }}
    />
  );
}
