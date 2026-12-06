import type { TFunction } from "i18next";

/** The Results card's hint: the text searched for, if any, and how many filters are active. */
export function resultsHint(t: TFunction, q: string | undefined, filterCount: number): string {
  const text = q?.trim();
  if (text) {
    return filterCount
      ? t("stats.resultsHintSearchFilters", { q: text, count: filterCount })
      : t("stats.resultsHintSearch", { q: text });
  }
  return filterCount ? t("stats.resultsHint", { count: filterCount }) : t("stats.resultsHintNone");
}
