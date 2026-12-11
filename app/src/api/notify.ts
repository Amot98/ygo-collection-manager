/**
 * Toasts (bottom left, 6 s, status icon and colour, one action — two when one toast announces two
 * things, each with its own —, `role=status`, or
 * `alert` for errors). Errors are worded from their code, never from the core's English message.
 */
import { toast } from "sonner";
import i18n from "@/i18n";
import { toCoreError } from "@/api/core";

export type ToastAction = { label: string; onClick: () => void };

export function errorText(error: unknown): string {
  const core = toCoreError(error);
  const columns = core.fields.map((f) => f.path).join(", ");
  return i18n.t(`errors.${core.code}`, { columns });
}

export function notifyError(error: unknown) {
  toast.error(errorText(error), { duration: 6000 });
}

export function notifySuccess(title: string, options: { description?: string; action?: ToastAction } = {}) {
  toast.success(title, { duration: 6000, description: options.description, action: options.action });
}

export function notifyInfo(
  title: string,
  options: { description?: string; action?: ToastAction; secondAction?: ToastAction } = {},
) {
  toast.info(title, {
    duration: 6000,
    description: options.description,
    action: options.action,
    // Sonner's second button; styled as the first (toaster.tsx).
    cancel: options.secondAction,
  });
}

/** A failure worded by the screen (not from an error code), with an action such as « Réessayer ». */
export function notifyFailure(title: string, options: { description?: string; action?: ToastAction } = {}) {
  toast.error(title, { duration: 8000, description: options.description, action: options.action });
}
