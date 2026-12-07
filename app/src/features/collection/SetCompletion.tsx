import { Link } from "@tanstack/react-router";
import { CircleCheck, Search, SearchX } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SetCompletion_Serialize as SetCompletion } from "@/bindings";
import { EmptyState } from "@/components/feedback/EmptyState";
import { Progress, Skeleton } from "@/components/ui/misc";
import { useCollectionNavigation } from "@/features/collection/navigation";
import { useFormat } from "@/lib/format";

/**
 * Ma collection, by set (D16): each set the matching copies hold a card of, the closest to
 * complete first — cards owned out of the set's, a bar, what the missing ones cost, and the way
 * to them in the Database.
 */
export function SetCompletionList({
  sets,
  filtered,
}: {
  sets: SetCompletion[] | undefined;
  filtered: boolean;
}) {
  const { t } = useTranslation();
  if (!sets) return <SetsSkeleton />;
  if (sets.length === 0)
    return (
      <EmptyState icon={SearchX} title={t("sets.none")}>
        <p>{t("sets.noneBody")}</p>
      </EmptyState>
    );
  return (
    <div className="flex flex-col gap-2">
      {filtered && <p className="text-caption text-fg-secondary">{t("sets.filtered")}</p>}
      <ul
        aria-label={t("sets.list")}
        className="flex flex-col overflow-hidden rounded-md border border-border bg-paper"
      >
        {sets.map((set) => (
          <SetRow key={set.code} set={set} />
        ))}
      </ul>
    </div>
  );
}

function SetRow({ set }: { set: SetCompletion }) {
  const { t } = useTranslation();
  const format = useFormat();
  const go = useCollectionNavigation();
  const missing = set.total - set.owned;
  const percent = set.total ? (set.owned / set.total) * 100 : 0;
  const share = new Intl.NumberFormat(format.locale, { style: "percent", maximumFractionDigits: 0 }).format(
    set.owned / Math.max(set.total, 1),
  );
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_minmax(0,14rem)_minmax(0,13rem)_auto] items-center gap-6 border-b border-border px-4 py-3 last:border-b-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <button
          type="button"
          className="flex min-w-0 items-baseline gap-2 text-left hover:underline"
          title={t("sets.showCopies", { code: set.code })}
          onClick={() => go((s) => ({ ...s, set: [set.code], view: undefined }))}
        >
          <span className="shrink-0 font-mono text-code text-primary-text">{set.code}</span>
          <span className="truncate text-body-strong">{set.name}</span>
        </button>
        {set.releaseDate && (
          <span className="text-caption text-fg-secondary">
            {t("sets.released", { date: format.date(set.releaseDate) })}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2 tabular-nums">
          <span className="text-body-strong">
            {t("sets.owned", { owned: format.number(set.owned), total: format.number(set.total) })}
          </span>
          <span className="text-caption text-fg-secondary">{share}</span>
        </div>
        <Progress
          value={percent}
          tone={missing === 0 ? "success" : "primary"}
          label={t("sets.progress", { code: set.code, share })}
        />
      </div>
      <div className="flex flex-col gap-0.5 text-caption tabular-nums">
        {missing === 0 ? (
          <span className="flex items-center gap-1.5 text-body-strong text-success">
            <CircleCheck aria-hidden className="size-4" />
            {t("sets.complete")}
          </span>
        ) : (
          <>
            <span className="text-body">
              {t("sets.missing", { count: missing, formatted: format.number(missing) })}
            </span>
            <span className="text-fg-secondary">
              {missing === set.missingUnpriced
                ? t("sets.costUnknown")
                : t("sets.cost", { amount: format.money(set.missingCostCents) })}
            </span>
            {set.missingUnpriced > 0 && missing !== set.missingUnpriced && (
              <span className="text-fg-secondary">{t("sets.unpriced", { count: set.missingUnpriced })}</span>
            )}
          </>
        )}
      </div>
      {missing > 0 ? (
        <Link
          to="/database"
          search={{ set: set.code, ownership: "missing" }}
          className="inline-flex h-control-sm items-center gap-1.5 rounded-md border border-border px-3 text-body-strong whitespace-nowrap transition-colors hover:bg-surface-hover"
          aria-label={t("sets.seeMissingIn", { code: set.code })}
        >
          <Search aria-hidden className="size-4" />
          {t("sets.seeMissing")}
        </Link>
      ) : (
        <span />
      )}
    </li>
  );
}

function SetsSkeleton() {
  return (
    <div className="flex flex-col overflow-hidden rounded-md border border-border bg-paper" aria-busy>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex h-row items-center gap-6 border-b border-border px-4 last:border-b-0">
          <Skeleton className="h-4 w-56" />
          <Skeleton className="ml-auto h-2 w-48" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-40" />
        </div>
      ))}
    </div>
  );
}
