import { useMemo } from "react";
import { useTranslation } from "react-i18next";

/**
 * Locale-aware formatting for the interface language: money from cents (EUR, as Cardmarket),
 * numbers, dates, relative times, durations. Every amount is shown with tabular figures by the
 * component that displays it, not here.
 */
export function useFormat() {
  const { i18n } = useTranslation();
  const locale = i18n.language === "en" ? "en-GB" : "fr-FR";
  return useMemo(() => {
    const money = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" });
    const number = new Intl.NumberFormat(locale);
    const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
    const date = new Intl.DateTimeFormat(locale, { dateStyle: "short" });
    const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
    const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });
    const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    const ordinalRules = new Intl.PluralRules(locale, { type: "ordinal" });
    const ordinalSuffix: Record<string, string> =
      locale === "fr-FR" ? { one: "re", other: "e" } : { one: "st", two: "nd", few: "rd", other: "th" };
    return {
      locale,
      money: (cents: number | null | undefined) => (cents == null ? "—" : money.format(cents / 100)),
      number: (value: number) => number.format(value),
      /** A ratio from 0 to 1, « 33,8 % »: one decimal at most. */
      percent: (ratio: number) => percent.format(ratio),
      /** « 1re », « 2e » / « 1st », « 2nd »: written as the language abbreviates ordinals. */
      ordinal: (value: number) =>
        `${value}${ordinalSuffix[ordinalRules.select(value)] ?? ordinalSuffix.other}`,
      date: (iso: string | null | undefined) => (iso ? date.format(new Date(iso)) : "—"),
      dateTime: (iso: string | null | undefined) => (iso ? dateTime.format(new Date(iso)) : "—"),
      time: (iso: string | null | undefined) => (iso ? time.format(new Date(iso)) : "—"),
      relative: (iso: string | null | undefined, now = Date.now()) => {
        if (!iso) return "—";
        const seconds = (new Date(iso).getTime() - now) / 1000;
        const steps: [Intl.RelativeTimeFormatUnit, number][] = [
          ["year", 31_536_000],
          ["month", 2_592_000],
          ["week", 604_800],
          ["day", 86_400],
          ["hour", 3_600],
          ["minute", 60],
        ];
        for (const [unit, size] of steps) {
          if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
        }
        return relative.format(Math.round(seconds), "second");
      },
      duration: (ms: number | null | undefined) => {
        if (ms == null) return "—";
        const total = Math.round(ms / 1000);
        const minutes = Math.floor(total / 60);
        const seconds = total % 60;
        return minutes ? `${minutes} min ${String(seconds).padStart(2, "0")} s` : `${seconds} s`;
      },
    };
  }, [locale]);
}

export type Format = ReturnType<typeof useFormat>;
