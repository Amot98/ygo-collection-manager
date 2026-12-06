import { Coins } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useCollectionSummary } from "@/api/queries";
import { StatCard } from "@/components/domain/layout";
import { useFormat } from "@/lib/format";

/**
 * Estimated value (dominant, gold), cards owned, results: present in both spaces.
 * The value is the core's (D10), never recomputed here.
 */
export function StatsBand({ results, resultsHint }: { results: number | null; resultsHint: string }) {
  const { t } = useTranslation();
  const format = useFormat();
  const summary = useCollectionSummary().data;
  const dash = t("common.none");
  return (
    <div className="grid grid-cols-[1.7fr_1fr_1fr] gap-4">
      <StatCard
        dominant
        icon={<Coins aria-hidden className="size-6" />}
        label={t("stats.estimatedValue")}
        value={summary ? format.money(summary.estimatedValueCents) : dash}
        hint={
          summary?.pricesUpdatedAt
            ? `${t("stats.estimatedHint", { date: format.date(summary.pricesUpdatedAt) })} · ${t("stats.declared", { value: format.money(summary.declaredValueCents) })}`
            : t("stats.estimatedNoPrices")
        }
      />
      <StatCard
        label={t("stats.cards")}
        value={summary ? format.number(summary.totalCards) : dash}
        hint={t("stats.cardsHint")}
      />
      <StatCard
        label={t("stats.results")}
        value={results == null ? dash : format.number(results)}
        hint={resultsHint}
      />
    </div>
  );
}
