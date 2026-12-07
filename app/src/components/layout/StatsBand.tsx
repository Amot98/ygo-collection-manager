import { Link } from "@tanstack/react-router";
import { Coins } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useCollectionSummary } from "@/api/queries";
import { StatCard } from "@/components/domain/layout";
import { ValueTrend } from "@/features/value/ValueHistory";
import { WHOLE_COLLECTION, type ValueScope } from "@/features/value/scope";
import { useFormat } from "@/lib/format";

/** Cardmarket publishes its prices every day: past this, the band suggests importing them again. */
const STALE_AFTER_DAYS = 7;

/** What a filtered collection search adds up to: the core's totals over every matching row. */
export type NarrowedTotals = { estimatedValueCents: number; declaredValueCents: number; totalCards: number };

/**
 * Estimated value (dominant, gold), cards owned, results: present in both spaces.
 * The value is the core's (D10), never recomputed here. With `narrowed` (a filtered collection
 * search), value and cards are those of the matching rows, the whole collection's in the hint.
 * Beside the value, its trend across price imports for `valueScope` (the whole collection by
 * default).
 */
export function StatsBand({
  results,
  resultsHint,
  narrowed,
  valueScope = WHOLE_COLLECTION,
}: {
  results: number | null;
  resultsHint: string;
  narrowed?: NarrowedTotals | null;
  valueScope?: ValueScope;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const summary = useCollectionSummary().data;
  const dash = t("common.none");
  const shown = narrowed ?? summary;
  const declared = shown ? t("stats.declared", { value: format.money(shown.declaredValueCents) }) : "";
  const pricesAt = summary?.pricesUpdatedAt;
  // Read once: a day's precision does not need the band to re-render as time passes.
  const [now] = useState(() => Date.now());
  const age = pricesAt ? Math.floor((now - Date.parse(pricesAt)) / 86_400_000) : 0;
  return (
    <div className="grid grid-cols-[1.7fr_1fr_1fr] gap-4">
      <StatCard
        dominant
        icon={<Coins aria-hidden className="size-6" />}
        label={t("stats.estimatedValue")}
        value={shown ? format.money(shown.estimatedValueCents) : dash}
        aside={<ValueTrend scope={narrowed ? valueScope : WHOLE_COLLECTION} narrowed={Boolean(narrowed)} />}
        hint={
          <>
            {narrowed && summary
              ? `${t("stats.estimatedNarrowed", { value: format.money(summary.estimatedValueCents) })} · ${declared}`
              : pricesAt
                ? `${t("stats.estimatedHint", { date: format.date(pricesAt) })} · ${declared}`
                : t("stats.estimatedNoPrices")}
            {age > STALE_AFTER_DAYS && (
              <span className="block text-warning">
                {t("stats.pricesStale", { count: age })}{" "}
                <Link
                  to="/settings/$tab"
                  params={{ tab: "data" }}
                  className="font-semibold underline underline-offset-2 hover:text-fg"
                >
                  {t("stats.updatePrices")}
                </Link>
              </span>
            )}
          </>
        }
      />
      <StatCard
        label={t("stats.cards")}
        value={shown ? format.number(shown.totalCards) : dash}
        hint={
          narrowed && summary
            ? t("stats.cardsHintNarrowed", { total: format.number(summary.totalCards) })
            : t("stats.cardsHint")
        }
      />
      <StatCard
        label={t("stats.results")}
        value={results == null ? dash : format.number(results)}
        hint={resultsHint}
      />
    </div>
  );
}
