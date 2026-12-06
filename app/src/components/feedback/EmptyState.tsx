import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const TONES = {
  primary: "bg-primary/12 text-primary-text",
  accent: "bg-accent/12 text-accent-text",
  error: "bg-error/12 text-error",
  warning: "bg-warning/12 text-warning",
} as const;

/** Icon in a tinted square, title, text, actions. */
export function EmptyState({
  icon: Icon,
  tone = "primary",
  title,
  children,
  actions,
  role,
  className,
}: {
  icon: LucideIcon;
  tone?: keyof typeof TONES;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  role?: "alert" | "status";
  className?: string;
}) {
  return (
    <section
      role={role}
      className={cn("mx-auto flex max-w-xl flex-col items-center gap-4 py-12 text-center", className)}
    >
      <span className={cn("flex size-14 items-center justify-center rounded-lg", TONES[tone])}>
        <Icon aria-hidden className="size-7" />
      </span>
      <h2 className="font-display text-h2">{title}</h2>
      {children && <div className="flex flex-col gap-2 text-body text-fg-secondary">{children}</div>}
      {actions && <div className="flex flex-wrap justify-center gap-2">{actions}</div>}
    </section>
  );
}
