import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** `icon` (or `leading`, any decorative node) goes before the label, which stays the accessible name. */
type Option<T extends string> = { value: T; label: string; icon?: LucideIcon; leading?: ReactNode };

/**
 * A choice among a few exclusive options, applied at once. Native buttons with
 * `aria-pressed`, grouped and labelled: no keyboard handling to reinvent.
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-md border border-border bg-field p-1">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex h-control-sm items-center gap-1.5 rounded-sm px-3 text-body-strong transition-colors",
              active ? "bg-primary/18 text-primary-text" : "text-fg-secondary hover:bg-surface-hover",
            )}
          >
            {option.icon && <option.icon aria-hidden className="size-4" />}
            {option.leading}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
