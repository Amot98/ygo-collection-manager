import * as PopoverPrimitive from "@radix-ui/react-popover";
import { ChevronDown } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export type Suggestion = { value: string; label: string; meta?: string };

/**
 * A code typed freely, with suggestions in a drop-down list (sets): the field stays a text input,
 * the list only helps. Arrows move through the list, Enter picks, Escape closes it; while the
 * list is closed, Enter and Escape reach the form as in any other field.
 */
export function SuggestInput({
  id,
  value,
  onChange,
  suggestions,
  label,
  toggleLabel,
  placeholder,
  invalid,
  describedBy,
  maxLength,
  icon,
  footer,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Already filtered for `value` by the caller. */
  suggestions: readonly Suggestion[];
  label: string;
  /** The drop-down button's name; without it, the list opens only from typing. */
  toggleLabel?: string;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  maxLength?: number;
  icon?: ReactNode;
  /** A line under the list, shown while something is typed even when nothing matches. */
  footer?: ReactNode;
}) {
  const listId = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const visible = open && (suggestions.length > 0 || (footer != null && value.trim() !== ""));
  const current = active >= 0 && active < suggestions.length ? active : -1;

  const show = () => {
    setOpen(true);
    setActive(-1);
  };
  const pick = (suggestion: Suggestion) => {
    onChange(suggestion.value);
    setOpen(false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!visible) {
        show();
        return;
      }
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((current + step + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter" && visible && current >= 0 && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const chosen = suggestions[current];
      if (chosen) pick(chosen);
    }
  };
  const insideAnchor = (target: EventTarget | null) =>
    target instanceof Node && Boolean(anchor.current?.contains(target));

  return (
    <PopoverPrimitive.Root open={visible} onOpenChange={setOpen}>
      <PopoverPrimitive.Anchor asChild>
        <div ref={anchor} className="relative">
          {icon && (
            <span className="pointer-events-none absolute top-1/2 left-3 flex -translate-y-1/2 text-fg-secondary">
              {icon}
            </span>
          )}
          <input
            id={id}
            type="text"
            role="combobox"
            autoComplete="off"
            spellCheck={false}
            aria-autocomplete="list"
            aria-expanded={visible}
            aria-controls={visible ? listId : undefined}
            aria-activedescendant={visible && current >= 0 ? `${listId}-${current}` : undefined}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            maxLength={maxLength}
            placeholder={placeholder}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              show();
            }}
            onClick={show}
            onBlur={() => setOpen(false)}
            onKeyDown={onKeyDown}
            className={cn(
              "h-control-md w-full rounded-sm border border-border bg-field font-mono text-body text-fg uppercase placeholder:font-sans placeholder:text-fg-disabled placeholder:normal-case focus-visible:border-border-active aria-[invalid=true]:border-error",
              icon ? "pl-9" : "pl-3",
              toggleLabel ? "pr-9" : "pr-3",
            )}
          />
          {toggleLabel && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={toggleLabel}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (visible) setOpen(false);
                else show();
                document.getElementById(id)?.focus();
              }}
              className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 items-center justify-center rounded-sm text-fg-secondary hover:bg-surface-hover"
            >
              <ChevronDown
                aria-hidden
                className={cn("size-4 transition-transform", visible && "rotate-180")}
              />
            </button>
          )}
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          // A list popup, not a dialog: the field keeps the focus.
          role="presentation"
          onInteractOutside={(e) => {
            if (insideAnchor(e.target)) e.preventDefault();
          }}
          onMouseDown={(e) => e.preventDefault()}
          className="z-50 w-[var(--radix-popover-trigger-width)] min-w-80 rounded-md border border-border bg-surface-elevated shadow-e2"
        >
          {suggestions.length > 0 && (
            <ul id={listId} role="listbox" aria-label={label} className="max-h-64 overflow-y-auto p-1">
              {suggestions.map((suggestion, index) => (
                <li
                  key={suggestion.value}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === current}
                  onMouseMove={() => setActive(index)}
                  onClick={() => pick(suggestion)}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-sm px-2 py-1.5",
                    index === current && "bg-surface-hover",
                  )}
                >
                  <span className="w-12 shrink-0 font-mono text-code font-semibold">{suggestion.value}</span>
                  <span className="min-w-0 flex-1 truncate text-body">{suggestion.label}</span>
                  {suggestion.meta && (
                    <span className="shrink-0 text-caption text-fg-secondary tabular-nums">
                      {suggestion.meta}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {footer && (
            <div
              className={cn(
                "px-3 py-2 text-caption text-fg-secondary",
                suggestions.length > 0 && "border-t border-border",
              )}
            >
              {footer}
            </div>
          )}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
