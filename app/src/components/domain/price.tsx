import { TrendingDown, TrendingUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PricePoint_Serialize as PricePoint } from "@/bindings";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

/** An amount in euros, tabular figures. `accent` for the market price highlight (gold). */
export function Price({
  cents,
  className,
  accent = false,
}: {
  cents: number | null | undefined;
  className?: string;
  accent?: boolean;
}) {
  const format = useFormat();
  return (
    <span className={cn("tabular-nums", accent && "text-accent-text", className)}>{format.money(cents)}</span>
  );
}

/**
 * ▲/▼ and the percentage between the current trend and a reference (the 30-day average): green
 * up, red down, with the sign written so colour is never the only signal.
 */
export function PriceTrend({
  current,
  reference,
}: {
  current: number | null | undefined;
  reference: number | null | undefined;
}) {
  const format = useFormat();
  if (current == null || !reference) return null;
  const change = (current - reference) / reference;
  if (Math.abs(change) < 0.001) return null;
  const up = change > 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-caption font-semibold tabular-nums",
        up ? "text-success" : "text-error",
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {up ? "+" : "−"}
      {new Intl.NumberFormat(format.locale, { style: "percent", maximumFractionDigits: 1 }).format(
        Math.abs(change),
      )}
    </span>
  );
}

/** A tiny line of a price's trend across imports (D11). Needs two points or more. */
export function Sparkline({
  points,
  width = 96,
  height = 26,
}: {
  points: PricePoint[];
  width?: number;
  height?: number;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const values = points.map((p) => p.trendCents).filter((v): v is number => v != null);
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = values.map(
    (v, i) =>
      [(i / (values.length - 1)) * (width - 4) + 2, height - 3 - ((v - min) / span) * (height - 6)] as const,
  );
  const last = coords[coords.length - 1];
  return (
    <svg
      role="img"
      aria-label={t("database.sparkline", {
        from: format.money(values[0]),
        to: format.money(values[values.length - 1]),
      })}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="text-primary-text"
    >
      <polyline
        points={coords.map(([x, y]) => `${x},${y}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {last && <circle cx={last[0]} cy={last[1]} r="2.5" fill="currentColor" />}
    </svg>
  );
}
