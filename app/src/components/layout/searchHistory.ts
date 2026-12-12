import { useCallback, useEffect, useState } from "react";

/** How many recent searches a space keeps. */
export const HISTORY_SIZE = 8;

/**
 * The list after searching `query`: first, once (case and surrounding spaces ignored, the latest
 * spelling kept), at most `HISTORY_SIZE` long. An empty query leaves the list as it was.
 */
export function remember(history: readonly string[], query: string): string[] {
  const text = query.trim();
  if (!text) return [...history];
  const key = text.toLocaleLowerCase();
  return [text, ...history.filter((q) => q.toLocaleLowerCase() !== key)].slice(0, HISTORY_SIZE);
}

/** A stored list, as untrusted as a typed URL: strings only, trimmed, deduplicated, capped. */
export function readHistory(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((q): q is string => typeof q === "string")
      .reduceRight<string[]>((list, q) => remember(list, q), []);
  } catch {
    return [];
  }
}

/**
 * A space's recent searches, kept in this window's storage under `ygo.searchHistory.{space}` (a
 * convenience of the window, like column widths: it never reaches the core). Most recent first.
 */
export function useSearchHistory(space: string | undefined) {
  const key = space ? `ygo.searchHistory.${space}` : null;
  const [history, setHistory] = useState<string[]>(() => {
    if (!key) return [];
    try {
      return readHistory(localStorage.getItem(key));
    } catch {
      return [];
    }
  });
  useEffect(() => {
    if (!key) return;
    try {
      localStorage.setItem(key, JSON.stringify(history));
    } catch {
      // Storage refused: the history still holds until the window closes.
    }
  }, [key, history]);
  return {
    history,
    remember: useCallback(
      (query: string) => {
        if (key) setHistory((h) => remember(h, query));
      },
      [key],
    ),
    forget: useCallback((query: string) => setHistory((h) => h.filter((q) => q !== query)), []),
    clear: useCallback(() => setHistory([]), []),
  };
}
