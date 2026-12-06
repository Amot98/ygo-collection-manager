import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";

/**
 * A button with only an icon: its label is mandatory, read by screen readers and shown as a
 * tooltip. A disabled one keeps its tooltip (it explains why), through a wrapping span.
 */
export function IconButton({
  label,
  hint,
  children,
  className,
  size = "md",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  hint?: string;
  children: ReactNode;
  size?: "sm" | "md";
}) {
  const button = (
    <button
      type="button"
      aria-label={label}
      className={cn(
        "inline-flex items-center justify-center rounded-md text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg disabled:pointer-events-none disabled:opacity-40",
        size === "md" ? "size-control-md" : "size-control-sm",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
  return (
    <Tooltip label={hint ?? label}>
      {props.disabled ? (
        <span tabIndex={0} className="inline-flex rounded-md">
          {button}
        </span>
      ) : (
        button
      )}
    </Tooltip>
  );
}
