import { Loader2 } from "lucide-react";
import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div aria-hidden className={cn("animate-pulse rounded-sm bg-surface-hover", className)} {...props} />
  );
}

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <Loader2
      aria-label={label}
      aria-hidden={!label}
      role={label ? "status" : undefined}
      className={cn("size-4 animate-spin", className)}
    />
  );
}

const BAR = {
  primary: "bg-primary",
  success: "bg-success",
  error: "bg-error",
  warning: "bg-warning",
  neutral: "bg-fg-disabled",
} as const;

/** A progress bar with its value for assistive technologies. */
export function Progress({
  value,
  tone = "primary",
  label,
  className,
}: {
  value: number;
  tone?: keyof typeof BAR;
  label: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken", className)}
    >
      {/* style-check: allow — the width is the value itself, not a design value */}
      <div
        className={cn("h-full rounded-full transition-[width]", BAR[tone])}
        style={{ width: `${clamped}%` }} /* style-check: allow — the value itself */
      />
    </div>
  );
}

const ALERT = {
  info: "border-info/45 bg-info/8 text-fg",
  warning: "border-warning/45 bg-warning/8 text-fg",
  error: "border-error/45 bg-error/8 text-fg",
  success: "border-success/45 bg-success/8 text-fg",
  accent: "border-accent/45 bg-accent/8 text-fg",
} as const;

/** Inline alert (tinted background at 8 %). Errors are announced. */
export function Alert({
  tone = "info",
  icon,
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof ALERT;
  icon?: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex items-start gap-3 rounded-md border p-3", ALERT[tone], className)}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title && <span className="text-body-strong">{title}</span>}
        {children && <span className="text-body text-fg-secondary">{children}</span>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** A keyboard key, as written in hints (« Ctrl », « Entrée »). */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-sm border border-border bg-surface-sunken px-1.5 font-mono text-code text-fg-secondary">
      {children}
    </kbd>
  );
}
