import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Command } from "cmdk";
import { Check, ChevronDown, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export type ComboOption = { value: string; label: string; hint?: string };

/**
 * A searchable list in a popover (sets, archetypes): one or several values. cmdk filters as you
 * type and gives the list its ARIA roles and arrow-key navigation.
 */
export function Combobox({
  label,
  placeholder,
  searchPlaceholder,
  empty,
  options,
  value,
  onChange,
  multiple = false,
  disabled,
  icon = <Search aria-hidden className="size-4 text-fg-secondary" />,
}: {
  label: string;
  placeholder: string;
  searchPlaceholder?: string;
  empty: string;
  options: readonly ComboOption[];
  value: string[];
  onChange: (value: string[]) => void;
  multiple?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.filter((o) => value.includes(o.value));
  const summary =
    selected.length === 0
      ? placeholder
      : multiple
        ? selected.map((o) => o.label).join(", ")
        : (selected[0]?.label ?? placeholder);
  const toggle = (option: string) => {
    if (!multiple) {
      onChange(value.includes(option) ? [] : [option]);
      setOpen(false);
      return;
    }
    onChange(value.includes(option) ? value.filter((v) => v !== option) : [...value, option]);
  };
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger
        disabled={disabled}
        aria-label={`${label} : ${summary}`}
        className="flex h-control-md w-full items-center gap-2 rounded-sm border border-border bg-field px-3 text-left text-body focus-visible:border-border-active disabled:opacity-50"
      >
        {icon}
        <span className={cn("min-w-0 flex-1 truncate", selected.length === 0 && "text-fg-secondary")}>
          {summary}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-fg-secondary" />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          className="z-50 w-[var(--radix-popover-trigger-width)] rounded-md border border-border bg-surface-elevated shadow-e2"
        >
          <Command label={label} className="flex flex-col">
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search aria-hidden className="size-4 text-fg-secondary" />
              <Command.Input
                placeholder={searchPlaceholder ?? placeholder}
                className="h-control-md flex-1 bg-transparent text-body outline-none placeholder:text-fg-disabled"
              />
            </div>
            <Command.List className="max-h-64 overflow-x-hidden overflow-y-auto p-1">
              <Command.Empty className="px-2 py-3 text-caption text-fg-secondary">{empty}</Command.Empty>
              {options.map((option) => (
                <Command.Item
                  key={option.value}
                  value={`${option.label} ${option.value}`}
                  onSelect={() => toggle(option.value)}
                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-body data-[selected=true]:bg-surface-hover"
                >
                  <Check
                    aria-hidden
                    className={cn("size-4 text-primary-text", !value.includes(option.value) && "invisible")}
                  />
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                  {option.hint && (
                    <span className="shrink-0 text-caption text-fg-secondary">{option.hint}</span>
                  )}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
