import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ValuePoint } from "@/bindings";
import { useValueHistory } from "@/api/queries";
import { PriceTrend, Sparkline } from "@/components/domain/price";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { CHART, chartGeometry, nearest } from "@/features/value/chart";
import type { ValueScope } from "@/features/value/scope";
import { cn } from "@/lib/cn";
import { useFormat, type Format } from "@/lib/format";

/**
 * The estimated value's trend beside it: a sparkline and the change since the oldest kept price
 * import, opening the full chart. Nothing until two imports exist.
 */
export function ValueTrend({ scope, narrowed }: { scope: ValueScope; narrowed: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const points = useValueHistory(scope.q, scope.filters).data ?? [];
  if (points.length < 2) return null;
  const first = points[0]?.estimatedValueCents;
  const last = points.at(-1)?.estimatedValueCents;
  return (
    <>
      <Button variant="outlined" size="sm" onClick={() => setOpen(true)}>
        <span aria-hidden>
          <Sparkline
            points={points.map((p) => ({ at: p.at, trendCents: p.estimatedValueCents }))}
            width={64}
            height={22}
          />
        </span>
        <span className="sr-only">{t("value.open")}</span>
        <PriceTrend current={last} reference={first} />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && <ValueHistoryDialog points={points} narrowed={narrowed} />}
      </Dialog>
    </>
  );
}

const signed = (format: Format, cents: number) => `${cents >= 0 ? "+" : "−"}${format.money(Math.abs(cents))}`;

function ValueHistoryDialog({ points, narrowed }: { points: ValuePoint[]; narrowed: boolean }) {
  const { t } = useTranslation();
  const format = useFormat();
  const first = points[0];
  const last = points.at(-1);
  return (
    <DialogContent
      width="xl"
      title={t("value.title")}
      description={t(narrowed ? "value.descriptionNarrowed" : "value.description", { count: points.length })}
    >
      <div className="flex flex-col gap-5 pb-1">
        {first && last && (
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-display text-stat-sm text-accent-text tabular-nums">
              {format.money(last.estimatedValueCents)}
            </span>
            <PriceTrend current={last.estimatedValueCents} reference={first.estimatedValueCents} />
            <span className="text-caption text-fg-secondary tabular-nums">
              {t("value.since", {
                amount: signed(format, last.estimatedValueCents - first.estimatedValueCents),
                date: format.date(first.at),
              })}
            </span>
          </div>
        )}
        <ValueChart points={points} />
        <section className="flex flex-col gap-2">
          <h3 className="text-body-strong">{t("value.details")}</h3>
          <table className="w-full text-body">
            <thead className="text-left text-caption text-fg-secondary">
              <tr>
                <th className="py-1 font-semibold">{t("value.date")}</th>
                <th className="py-1 text-right font-semibold">{t("value.value")}</th>
                <th className="py-1 text-right font-semibold">{t("value.change")}</th>
                <th className="py-1 text-right font-semibold">{t("value.priced")}</th>
              </tr>
            </thead>
            <tbody>
              {points
                .map((point, i) => ({ point, previous: points[i - 1] }))
                .reverse()
                .map(({ point, previous }) => (
                  <tr key={point.at + String(point.estimatedValueCents)} className="border-t border-border">
                    <td className="py-1.5 tabular-nums">{format.date(point.at)}</td>
                    <td className="py-1.5 text-right text-accent-text tabular-nums">
                      {format.money(point.estimatedValueCents)}
                    </td>
                    <td className="py-1.5 text-right text-fg-secondary tabular-nums">
                      {previous
                        ? signed(format, point.estimatedValueCents - previous.estimatedValueCents)
                        : t("common.none")}
                    </td>
                    <td className="py-1.5 text-right text-fg-secondary tabular-nums">
                      {format.number(point.pricedRows)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      </div>
    </DialogContent>
  );
}

/**
 * One series, so no legend: the title names it. A 2px line in the value's gold, a marker per
 * import, the last value labelled directly; hover or the arrow keys move a crosshair that snaps to
 * the nearest import and shows its details. Every value is also in the table below.
 */
function ValueChart({ points }: { points: ValuePoint[] }) {
  const { t } = useTranslation();
  const format = useFormat();
  const svg = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const { points: plotted, ticks, labelled } = useMemo(() => chartGeometry(points), [points]);
  const axisMoney = useMemo(
    () =>
      new Intl.NumberFormat(format.locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }),
    [format.locale],
  );
  const last = plotted.length - 1;
  const lastPoint = plotted[last];
  // The last value's label goes on the side the line does not come from: below the point when the
  // value fell into it (if that leaves room above the dates), above otherwise. A halo in the
  // dialog's colour keeps it readable wherever the line still passes.
  const beforeLast = plotted[last - 1];
  const labelBelow =
    lastPoint != null &&
    beforeLast != null &&
    beforeLast.y < lastPoint.y &&
    lastPoint.y + 24 <= CHART.height - CHART.bottom + 12;
  const shown = active == null ? null : plotted[active];
  const previous = active == null ? undefined : plotted[active - 1];

  const track = (event: PointerEvent<SVGSVGElement>) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box?.width) return;
    setActive(nearest(plotted, ((event.clientX - box.left) / box.width) * CHART.width));
  };
  const step = (event: KeyboardEvent<SVGSVGElement>) => {
    const moves: Record<string, (i: number) => number> = {
      ArrowLeft: (i) => Math.max(0, i - 1),
      ArrowRight: (i) => Math.min(last, i + 1),
      Home: () => 0,
      End: () => last,
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      setActive((i) => move(i ?? last));
    } else if (event.key === "Escape" && active != null) {
      event.stopPropagation();
      setActive(null);
    }
  };

  return (
    <div className="relative">
      <svg
        ref={svg}
        viewBox={`0 0 ${CHART.width} ${CHART.height}`}
        role="img"
        aria-label={t("value.chart", {
          from: format.money(points[0]?.estimatedValueCents),
          fromDate: format.date(points[0]?.at),
          to: format.money(points.at(-1)?.estimatedValueCents),
          toDate: format.date(points.at(-1)?.at),
        })}
        tabIndex={0}
        onPointerMove={track}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(last)}
        onBlur={() => setActive(null)}
        onKeyDown={step}
        className="block h-auto w-full touch-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        {ticks.map((tick) => (
          <g key={tick.cents}>
            <line
              x1={CHART.left}
              x2={CHART.width - CHART.right}
              y1={tick.y}
              y2={tick.y}
              className="stroke-border"
              strokeWidth={1}
            />
            <text
              x={CHART.left - 10}
              y={tick.y}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-fg-secondary text-caption tabular-nums"
            >
              {axisMoney.format(tick.cents / 100)}
            </text>
          </g>
        ))}
        {labelled.map((i) => {
          const point = plotted[i];
          if (!point) return null;
          const anchor = i === last ? "end" : i === 0 ? "start" : "middle";
          return (
            <text
              key={i}
              x={point.x}
              y={CHART.height - 10}
              textAnchor={anchor}
              className="fill-fg-secondary text-caption tabular-nums"
            >
              {format.date(point.at)}
            </text>
          );
        })}
        {shown && (
          <line
            x1={shown.x}
            x2={shown.x}
            y1={CHART.top}
            y2={CHART.height - CHART.bottom}
            className="stroke-fg-secondary"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        )}
        <g className="text-accent-text">
          <polyline
            points={plotted.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {plotted.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={i === active ? 6 : 4}
              fill="currentColor"
              className="stroke-surface-elevated"
              strokeWidth={2}
            />
          ))}
          {lastPoint && active !== last && (
            <text
              x={lastPoint.x}
              y={labelBelow ? lastPoint.y + 24 : lastPoint.y - 14}
              textAnchor="end"
              strokeWidth={4}
              strokeLinejoin="round"
              paintOrder="stroke"
              className="fill-accent-text stroke-surface-elevated text-caption font-semibold tabular-nums"
            >
              {format.money(lastPoint.estimatedValueCents)}
            </text>
          )}
        </g>
      </svg>
      {shown && (
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute -mt-3 flex -translate-y-full flex-col gap-0.5 rounded-md border border-border bg-surface-elevated px-3 py-2 text-caption whitespace-nowrap shadow-e2",
            shown.x > CHART.width * 0.75
              ? "-translate-x-full"
              : shown.x > CHART.width * 0.25 && "-translate-x-1/2",
          )}
          style={{ left: `${(shown.x / CHART.width) * 100}%`, top: `${(shown.y / CHART.height) * 100}%` }} // style-check: allow a point's position
        >
          <span className="text-fg-secondary">{format.date(shown.at)}</span>
          <span className="text-body-strong text-accent-text tabular-nums">
            {format.money(shown.estimatedValueCents)}
          </span>
          {previous && (
            <span className="text-fg-secondary tabular-nums">
              {t("value.sincePrevious", {
                amount: signed(format, shown.estimatedValueCents - previous.estimatedValueCents),
              })}
            </span>
          )}
          <span className="text-fg-secondary tabular-nums">
            {t("value.pricedRows", { count: shown.pricedRows })}
          </span>
        </div>
      )}
    </div>
  );
}
