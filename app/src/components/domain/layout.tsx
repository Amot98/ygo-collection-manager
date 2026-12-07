import * as CollapsiblePrimitive from "@radix-ui/react-collapsible";
import { ChevronDown, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/field";
import { cn } from "@/lib/cn";

/** Overline + value + subtitle; `aside` follows the value on its line (a trend, an action). */
export function StatCard({
  label,
  value,
  hint,
  icon,
  aside,
  dominant = false,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  aside?: ReactNode;
  dominant?: boolean;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex items-center gap-4 rounded-md border bg-paper p-4",
        dominant ? "border-accent/45" : "border-border",
        className,
      )}
    >
      {icon && (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent/12 text-accent-text">
          {icon}
        </span>
      )}
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-overline text-fg-secondary uppercase">{label}</h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span
            className={cn(
              "font-display tabular-nums",
              dominant ? "text-stat text-accent-text" : "text-stat-sm",
            )}
          >
            {value}
          </span>
          {aside}
        </div>
        {hint && <span className="text-caption text-fg-secondary">{hint}</span>}
      </div>
    </section>
  );
}

/** « Set : LOB » with a remove button. */
export function ActiveFilterChip({
  label,
  value,
  onRemove,
}: {
  label: string;
  value: string;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const text = t("filters.chip", { label, value });
  return (
    <span className="inline-flex h-control-sm items-center gap-1 rounded-full border border-border bg-paper pr-1 pl-3 text-body-strong">
      <span className="max-w-64 truncate">{text}</span>
      <button
        type="button"
        aria-label={t("filters.removeChip", { label: text })}
        onClick={onRemove}
        className="rounded-full p-1 text-fg-secondary hover:bg-surface-hover hover:text-fg"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </span>
  );
}

/** A collapsible filter section with its active count. */
export function FilterGroup({
  title,
  count = 0,
  defaultOpen = true,
  children,
}: {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <CollapsiblePrimitive.Root open={open} onOpenChange={setOpen} className="border-b border-border py-3">
      <CollapsiblePrimitive.Trigger className="flex w-full items-center justify-between gap-2 py-1 text-left">
        <span className="text-body-strong">{title}</span>
        <span className="flex items-center gap-2">
          {count > 0 && (
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary text-overline text-primary-fg tabular-nums">
              {count}
            </span>
          )}
          <ChevronDown
            aria-hidden
            className={cn("size-4 text-fg-secondary transition-transform", open && "rotate-180")}
          />
        </span>
      </CollapsiblePrimitive.Trigger>
      <CollapsiblePrimitive.Content className="pt-2">{children}</CollapsiblePrimitive.Content>
    </CollapsiblePrimitive.Root>
  );
}

/** Two numbers, min – max, with an optional unit. */
export function RangeField({
  label,
  min,
  max,
  onChange,
  unit,
  step = 1,
}: {
  label: string;
  min: number | null;
  max: number | null;
  onChange: (min: number | null, max: number | null) => void;
  unit?: string;
  step?: number;
}) {
  const { t } = useTranslation();
  const parse = (value: string) => (value.trim() === "" ? null : Number(value.replace(",", ".")));
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="pb-1 text-caption text-fg-secondary">{label}</legend>
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Input
            type="number"
            inputMode="decimal"
            step={step}
            aria-label={`${label} ${t("common.min")}`}
            placeholder={t("common.min")}
            value={min ?? ""}
            onChange={(e) => onChange(parse(e.target.value), max)}
          />
          {unit && (
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-caption text-fg-secondary">
              {unit}
            </span>
          )}
        </div>
        <span aria-hidden className="text-fg-secondary">
          –
        </span>
        <div className="relative flex-1">
          <Input
            type="number"
            inputMode="decimal"
            step={step}
            aria-label={`${label} ${t("common.max")}`}
            placeholder={t("common.max")}
            value={max ?? ""}
            onChange={(e) => onChange(min, parse(e.target.value))}
          />
          {unit && (
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-caption text-fg-secondary">
              {unit}
            </span>
          )}
        </div>
      </div>
    </fieldset>
  );
}
