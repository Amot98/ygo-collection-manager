import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/**
 * Button (no elevation, no uppercase, weight 600, heights 30/36/44). `loading`
 * keeps the width, blocks a second click and announces itself.
 */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-body-strong whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        contained: "bg-primary text-primary-fg hover:bg-primary/90",
        outlined: "border border-border text-fg hover:bg-surface-hover",
        text: "text-primary-text hover:bg-primary/8",
        danger: "border border-error/45 text-error hover:bg-error/8",
        dangerSolid: "bg-error text-error-fg hover:bg-error/90",
        dangerText: "text-error hover:bg-error/8",
        tonal: "bg-primary/15 text-primary-text hover:bg-primary/22",
      },
      size: {
        sm: "h-control-sm px-3",
        md: "h-control-md px-4",
        lg: "h-control-lg px-6",
      },
    },
    defaultVariants: { variant: "contained", size: "md" },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & { loading?: boolean };

export function Button({
  className,
  variant,
  size,
  loading = false,
  disabled,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Loader2 aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}
