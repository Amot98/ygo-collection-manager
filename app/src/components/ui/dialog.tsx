import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";

/**
 * Dialogs and side sheets (elevation 3, backdrop token). Radix traps the focus,
 * closes on Échap and gives the focus back to what opened it.
 */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

function Overlay() {
  return <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-backdrop" />;
}

function Header({
  title,
  description,
  onCloseLabel,
}: {
  title: ReactNode;
  description?: ReactNode;
  onCloseLabel: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <DialogPrimitive.Title className="font-display text-h2">{title}</DialogPrimitive.Title>
        {description ? (
          <DialogPrimitive.Description className="text-caption text-fg-secondary">
            {description}
          </DialogPrimitive.Description>
        ) : (
          <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
        )}
      </div>
      <DialogPrimitive.Close
        aria-label={onCloseLabel}
        className="rounded-md p-1 text-fg-secondary hover:bg-surface-hover hover:text-fg"
      >
        <X aria-hidden className="size-5" />
      </DialogPrimitive.Close>
    </div>
  );
}

const WIDTHS = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-2xl", xl: "max-w-3xl" } as const;

export function DialogContent({
  title,
  description,
  width = "md",
  footer,
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof DialogPrimitive.Content>, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  width?: keyof typeof WIDTHS;
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        className={cn(
          "fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-lg border border-border bg-surface-elevated p-6 shadow-e3",
          WIDTHS[width],
          className,
        )}
        {...props}
      >
        <Header title={title} description={description} onCloseLabel={t("common.close")} />
        <div className="relative -mx-6 min-h-0 flex-1 overflow-y-auto px-6">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2">{footer}</div>}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/** A panel sliding over the right edge (the card form, 520 px; filters below 1100 px). */
export function SheetContent({
  title,
  description,
  footer,
  children,
  side = "right",
  className,
  ...props
}: Omit<ComponentProps<typeof DialogPrimitive.Content>, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  side?: "right" | "left";
}) {
  const { t } = useTranslation();
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        className={cn(
          "fixed inset-y-0 z-50 flex w-sheet max-w-full flex-col border-border bg-surface-elevated shadow-e3",
          side === "right" ? "right-0 border-l" : "left-0 border-r",
          className,
        )}
        {...props}
      >
        <div className="px-5 pt-5 pb-3">
          <Header title={title} description={description} onCloseLabel={t("common.close")} />
        </div>
        <div className="relative min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="border-t border-border px-5 py-4">{footer}</div>}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
