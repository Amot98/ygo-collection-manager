import { useCallback, useEffect, useState } from "react";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

/**
 * Widths the user dragged, kept in this window's storage under `key` (a layout preference, not
 * data: it never reaches the core). Unknown or out-of-range stored values fall back to the default.
 */
export function useStoredWidths<K extends string>(
  key: string,
  defaults: Record<K, number>,
  limits: Record<K, { min: number; max: number }>,
) {
  const [widths, setWidths] = useState<Record<K, number>>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<Record<K, unknown>>;
      const result = { ...defaults };
      for (const name of Object.keys(defaults) as K[]) {
        const value = stored[name];
        if (typeof value === "number" && Number.isFinite(value)) {
          result[name] = clamp(value, limits[name].min, limits[name].max);
        }
      }
      return result;
    } catch {
      return { ...defaults };
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(widths));
    } catch {
      // Storage refused (private mode, quota): the widths still apply until the window closes.
    }
  }, [key, widths]);
  const setWidth = useCallback(
    (name: K, value: number) =>
      setWidths((w) => ({ ...w, [name]: clamp(value, limits[name].min, limits[name].max) })),
    [limits],
  );
  const reset = useCallback((name: K) => setWidths((w) => ({ ...w, [name]: defaults[name] })), [defaults]);
  return { widths, setWidth, reset };
}
