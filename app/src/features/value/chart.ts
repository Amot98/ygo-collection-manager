/**
 * The geometry of the value chart, apart from React so it can be tested: where each point sits,
 * which round amounts the y axis shows, which dates the x axis can show without overlapping.
 */
import type { ValuePoint } from "@/bindings";

export const CHART = { width: 720, height: 260, left: 84, right: 28, top: 20, bottom: 36 } as const;
/** The narrowest gap, in chart units, between two date labels on the x axis. */
const LABEL_GAP = 92;

export type PlottedPoint = ValuePoint & { x: number; y: number };

export type ChartGeometry = {
  points: PlottedPoint[];
  /** Round amounts (cents) for the y axis, bottom first, each with its height. */
  ticks: { cents: number; y: number }[];
  /** Indexes of the points whose date the x axis shows. */
  labelled: number[];
};

/**
 * A step of 1, 2, 2.5 or 5 × 10ⁿ that cuts `span` into about `count` parts, in cents of whole
 * euros or more.
 */
export function niceStep(span: number, count = 4): number {
  const raw = Math.max(span / count, 100);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw);
  return step ?? 10 * power;
}

/**
 * Points on a time scale (on even steps when every point has the same date), the y axis from the
 * round amount below the lowest value to the one above the highest — not from zero: the chart is
 * about how the value moves.
 */
export function chartGeometry(points: ValuePoint[]): ChartGeometry {
  const { width, height, left, right, top, bottom } = CHART;
  const values = points.map((p) => p.estimatedValueCents);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = high === low ? Math.max(high * 0.1, 1000) : 0;
  const step = niceStep(high - low + 2 * pad);
  const min = Math.max(0, Math.floor((low - pad) / step) * step);
  const max = Math.max(Math.ceil((high + pad) / step) * step, min + step);

  const times = points.map((p) => new Date(p.at).getTime());
  const first = times[0] ?? 0;
  const span = (times.at(-1) ?? 0) - first;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const xOf = (i: number) =>
    left +
    (span > 0
      ? (((times[i] ?? first) - first) / span) * plotWidth
      : points.length > 1
        ? (i / (points.length - 1)) * plotWidth
        : plotWidth / 2);
  const yOf = (cents: number) => top + plotHeight - ((cents - min) / (max - min)) * plotHeight;

  const plotted = points.map((p, i) => ({ ...p, x: xOf(i), y: yOf(p.estimatedValueCents) }));
  const ticks: ChartGeometry["ticks"] = [];
  for (let cents = min; cents <= max + step / 2; cents += step) ticks.push({ cents, y: yOf(cents) });

  // The last date always shows; earlier ones only where they leave room, from the first.
  const labelled: number[] = [];
  const lastX = plotted.at(-1)?.x ?? 0;
  let previousX = -Infinity;
  plotted.slice(0, -1).forEach((p, i) => {
    if (p.x - previousX >= LABEL_GAP && lastX - p.x >= LABEL_GAP) {
      labelled.push(i);
      previousX = p.x;
    }
  });
  if (plotted.length) labelled.push(plotted.length - 1);
  return { points: plotted, ticks, labelled };
}

/** The point nearest to `x` (chart units) along the x axis. */
export function nearest(points: PlottedPoint[], x: number): number {
  let best = 0;
  points.forEach((p, i) => {
    if (Math.abs(p.x - x) < Math.abs((points[best]?.x ?? 0) - x)) best = i;
  });
  return best;
}
