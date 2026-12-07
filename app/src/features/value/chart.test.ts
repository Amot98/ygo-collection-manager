import { describe, expect, it } from "vitest";
import { CHART, chartGeometry, nearest, niceStep } from "@/features/value/chart";

const point = (at: string, estimatedValueCents: number) => ({ at, estimatedValueCents, pricedRows: 1 });

describe("value chart", () => {
  it("steps the y axis by round amounts, whole euros at least", () => {
    expect(niceStep(40_000)).toBe(10_000);
    expect(niceStep(9_000)).toBe(2_500);
    expect(niceStep(10)).toBe(100);
  });

  it("frames the values between round amounts, not from zero", () => {
    const { ticks, points } = chartGeometry([
      point("2026-09-30T00:00:00Z", 123_400),
      point("2026-10-31T00:00:00Z", 141_000),
    ]);
    expect(ticks.map((t) => t.cents)).toEqual([120_000, 125_000, 130_000, 135_000, 140_000, 145_000]);
    expect(points[0]?.y).toBeLessThan(CHART.height - CHART.bottom);
    expect(points[1]?.y).toBeGreaterThan(CHART.top);
  });

  it("places points by date, and evenly when they share one", () => {
    const dated = chartGeometry([
      point("2026-10-01T00:00:00Z", 100),
      point("2026-10-02T00:00:00Z", 200),
      point("2026-10-11T00:00:00Z", 300),
    ]).points.map((p) => Math.round(p.x));
    expect(dated).toEqual([CHART.left, CHART.left + 61, CHART.width - CHART.right]);
    const same = chartGeometry([point("2026-10-01T00:00:00Z", 100), point("2026-10-01T00:00:00Z", 200)]);
    expect(same.points.map((p) => p.x)).toEqual([CHART.left, CHART.width - CHART.right]);
  });

  it("labels the last date always, and earlier ones only where they fit", () => {
    const { labelled } = chartGeometry([
      point("2026-10-01T00:00:00Z", 100),
      point("2026-10-02T00:00:00Z", 200),
      point("2026-10-20T00:00:00Z", 250),
      point("2026-10-31T00:00:00Z", 300),
    ]);
    expect(labelled).toEqual([0, 2, 3]);
  });

  it("finds the point nearest to the pointer", () => {
    const { points } = chartGeometry([point("2026-10-01T00:00:00Z", 1), point("2026-10-31T00:00:00Z", 2)]);
    expect(nearest(points, 0)).toBe(0);
    expect(nearest(points, CHART.width)).toBe(1);
  });
});
