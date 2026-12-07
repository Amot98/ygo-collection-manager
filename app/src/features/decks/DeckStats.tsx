import { Coins, Gem } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatCard } from "@/components/domain/layout";
import { LIMITS, ZONE_MAX, ZONES, type DeckLists, type Zone } from "@/features/decks/rules";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

export type GenesysSummary = { points: number; cap: number; over: number; forbiddenCount: number } | null;

/**
 * Composition (three gauges), ownership, and the deck's value — or its Genesys points while the
 * Genesys check is on.
 */
export function DeckStats({
  lists,
  owned,
  missingCount,
  missingValueCents,
  valueCents,
  priced,
  genesys,
  showGenesys,
}: {
  lists: DeckLists;
  owned: number;
  missingCount: number;
  missingValueCents: number;
  valueCents: number;
  priced: boolean;
  /** `null`: the point list was never imported. */
  genesys: GenesysSummary;
  showGenesys: boolean;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const total = lists.main.length + lists.extra.length + lists.side.length;
  return (
    <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <section className="col-span-2 flex flex-col gap-2 rounded-md border border-border bg-paper px-4 py-3 @3xl:col-span-1">
        <h2 className="text-overline text-fg-secondary uppercase">{t("decks.stats.composition")}</h2>
        {ZONES.map((zone) => (
          <Gauge key={zone} zone={zone} count={lists[zone].length} />
        ))}
      </section>
      <StatCard
        label={t("decks.stats.ownership")}
        value={`${owned}/${total}`}
        hint={
          missingCount > 0
            ? t("decks.stats.missing", { count: missingCount, value: format.money(missingValueCents) })
            : t("decks.stats.complete")
        }
      />
      {showGenesys ? (
        <StatCard
          dominant
          icon={<Gem aria-hidden className="size-6" />}
          label={t("decks.stats.genesys")}
          value={
            genesys ? (
              <span className={cn(genesys.over > 0 && "text-error")}>
                {format.number(genesys.points)}/{format.number(genesys.cap)}
              </span>
            ) : (
              t("common.none")
            )
          }
          hint={
            !genesys
              ? t("decks.stats.genesysNone")
              : [
                  genesys.over > 0
                    ? t("decks.stats.genesysOver", { over: format.number(genesys.over) })
                    : t("decks.stats.genesysLeft", { left: format.number(genesys.cap - genesys.points) }),
                  genesys.forbiddenCount > 0 &&
                    t("decks.stats.genesysForbidden", { count: genesys.forbiddenCount }),
                ]
                  .filter(Boolean)
                  .join(" · ")
          }
        />
      ) : (
        <StatCard
          dominant
          icon={<Coins aria-hidden className="size-6" />}
          label={t("decks.stats.value")}
          value={priced ? format.money(valueCents) : t("common.none")}
          hint={priced ? t("decks.stats.valueHint") : t("decks.stats.noPrices")}
        />
      )}
    </div>
  );
}

/** One zone's size against its limits: a mark at 40 on the Main Deck, colour by state. */
function Gauge({ zone, count }: { zone: Zone; count: number }) {
  const { t } = useTranslation();
  const max = ZONE_MAX[zone];
  const out = count > max || (zone === "main" && count < LIMITS.mainMin && count > 0);
  const full = count === max;
  const tone = count > max ? "bg-error" : out ? "bg-warning" : full ? "bg-fg-secondary" : "bg-primary";
  const label = t(`decks.zoneShort.${zone}`);
  const width = `${Math.min(100, (count / max) * 100)}%`;
  return (
    <div className="grid grid-cols-[3.25rem_minmax(0,1fr)_4rem] items-center gap-2.5 text-caption">
      <span className="text-fg-secondary">{label}</span>
      <span
        role="meter"
        aria-label={t("decks.stats.gauge", { zone: label, count, max })}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={count}
        className="relative h-1.5 rounded-full bg-surface-hover"
      >
        <span
          className={cn("block h-full rounded-full", tone)}
          style={{ width }} /* style-check: allow — the value */
        />
        {zone === "main" && (
          <span
            aria-hidden
            className="absolute -top-0.75 h-3 w-0.5 bg-fg-secondary"
            style={{ left: `${(LIMITS.mainMin / max) * 100}%` }} /* style-check: allow — the 40-card mark */
          />
        )}
      </span>
      <span className={cn("text-right font-mono font-semibold tabular-nums", out && "text-warning")}>
        {count}/{max}
      </span>
    </div>
  );
}
