import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const pill =
  "inline-flex items-center gap-1.5 rounded-full border border-border px-3 h-control-sm text-body-strong text-fg-secondary transition-colors hover:bg-surface-hover data-[state=on]:border-primary/45 data-[state=on]:bg-primary/15 data-[state=on]:text-primary-text";

/** Filter pills: several can be on, a check marks them. */
export function PillGroup<T extends string>({
  label,
  value,
  onValueChange,
  options,
  className,
}: {
  label: string;
  value: T[];
  onValueChange: (value: T[]) => void;
  options: readonly { value: T; label: ReactNode; title?: string }[];
  className?: string;
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="multiple"
      aria-label={label}
      value={value}
      onValueChange={(v) => onValueChange(v as T[])}
      className={cn("flex flex-wrap gap-1.5", className)}
    >
      {options.map((option) => (
        <ToggleGroupPrimitive.Item
          key={option.value}
          value={option.value}
          title={option.title}
          className={pill}
        >
          {value.includes(option.value) && <Check aria-hidden className="size-3.5" />}
          {option.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}

/** Exclusive choice shown as a segmented control (possession, scope, language). */
export function SegmentedGroup<T extends string>({
  label,
  value,
  onValueChange,
  options,
  className,
  size = "md",
}: {
  label: string;
  value: T;
  onValueChange: (value: T) => void;
  options: readonly { value: T; label: ReactNode; disabled?: boolean }[];
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(v) => v && onValueChange(v as T)}
      className={cn("inline-flex rounded-md border border-border bg-field p-1", className)}
    >
      {options.map((option) => (
        <ToggleGroupPrimitive.Item
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          className={cn(
            "flex-1 rounded-sm px-2 text-body-strong whitespace-nowrap text-fg-secondary transition-colors hover:bg-surface-hover disabled:opacity-40 data-[state=on]:bg-primary/18 data-[state=on]:text-primary-text",
            size === "md" ? "h-control-sm" : "h-6 text-caption",
          )}
        >
          {option.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}
