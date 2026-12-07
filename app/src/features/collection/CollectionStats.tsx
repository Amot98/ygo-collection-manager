import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CollectionBreakdown_Serialize as CollectionBreakdown, Tally } from "@/bindings";
import { Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { useCollectionNavigation } from "@/features/collection/navigation";
import type { CollectionSearch } from "@/features/collection/search";
import { cn } from "@/lib/cn";
import { useFormat } from "@/lib/format";

export type Measure = "copies" | "value";

/** Sets and archetypes shown before the rest is folded into one line. */
const SHOWN = 8;

type Part = {
  key: string;
  label: ReactNode;
  /** Its name in the button's title and the screen reader's « filter on ». */
  name: string;
  tally: Tally;
  /** Narrows the collection to this part; absent for a part no filter can name. */
  filter?: (search: CollectionSearch) => CollectionSearch;
};

const amount = (tally: Tally, measure: Measure) => (measure === "copies" ? tally.copies : tally.valueCents);

/**
 * Ma collection, in statistics (D18): how the copies a search matches divide up by rarity,
 * language, condition, set and archetype, counted in copies or in estimated value. One bar per
 * part, scaled to the dimension's largest; each part narrows the collection to it.
 */
export function CollectionStats({
  breakdown,
  filtered,
}: {
  breakdown: CollectionBreakdown | undefined;
  filtered: boolean;
}) {
  const { t } = useTranslation();
  const [measure, setMeasure] = useState<Measure>("copies");
  if (!breakdown) return <StatsSkeleton />;

  const byMeasure = (parts: Part[]) =>
    [...parts].sort((a, b) => amount(b.tally, measure) - amount(a.tally, measure));
  const vocabulary = (code: string, label: string) => (
    <>
      <span className="w-6 shrink-0 font-mono text-code text-fg-secondary">{code}</span>
      <span className="truncate">{label}</span>
    </>
  );

  const rarities: Part[] = breakdown.rarities.map(({ rarity, ...tally }) => ({
    key: rarity,
    label: <span className="truncate">{t(`rarities.${rarity}`)}</span>,
    name: t(`rarities.${rarity}`),
    tally,
    filter: rarity === "UNKNOWN" ? undefined : (s) => ({ ...s, rarity: [rarity] }),
  }));
  const languages: Part[] = breakdown.languages.map(({ language, ...tally }) => ({
    key: language,
    label: vocabulary(language, t(`languages.${language}`)),
    name: t(`languages.${language}`),
    tally,
    filter: (s) => ({ ...s, language: [language] }),
  }));
  const conditions: Part[] = breakdown.conditions.map(({ condition, ...tally }) => ({
    key: condition,
    label: vocabulary(condition, t(`conditions.${condition}`)),
    name: t(`conditions.${condition}`),
    tally,
    filter: (s) => ({ ...s, condition: [condition] }),
  }));
  const sets: Part[] = breakdown.sets.map(({ code, name, ...tally }) => ({
    key: code,
    label: (
      <>
        <span className="shrink-0 font-mono text-code text-primary-text">{code}</span>
        {name && <span className="truncate">{name}</span>}
      </>
    ),
    name: name ? `${code} · ${name}` : code,
    tally,
    filter: (s) => ({ ...s, set: [code] }),
  }));
  const archetypes: Part[] = breakdown.archetypes.map(({ archetype, ...tally }) => ({
    key: archetype ?? "",
    label: archetype ? (
      <span className="truncate">{archetype}</span>
    ) : (
      <span className="truncate text-fg-secondary italic">{t("breakdown.noArchetype")}</span>
    ),
    name: archetype ?? t("breakdown.noArchetype"),
    tally,
    filter: archetype ? (s) => ({ ...s, archetype: [archetype] }) : undefined,
  }));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<Measure>
          label={t("breakdown.measure")}
          value={measure}
          onChange={setMeasure}
          options={[
            { value: "copies", label: t("breakdown.copies") },
            { value: "value", label: t("breakdown.value") },
          ]}
        />
        <p className="text-caption text-fg-secondary">
          {measure === "value" ? t("breakdown.valueHint") : t("breakdown.copiesHint")}
          {filtered && ` ${t("breakdown.filtered")}`}
        </p>
      </div>
      {/* Columns, not a grid: the panels' heights differ, each column packs its own. */}
      <div className="columns-1 gap-3 lg:columns-2">
        <Dimension title={t("breakdown.rarity")} parts={rarities} total={breakdown.total} measure={measure} />
        <Dimension
          title={t("breakdown.language")}
          parts={languages}
          total={breakdown.total}
          measure={measure}
        />
        <Dimension
          title={t("breakdown.condition")}
          parts={conditions}
          total={breakdown.total}
          measure={measure}
        />
        <Dimension
          title={t("breakdown.set")}
          parts={byMeasure(sets)}
          total={breakdown.total}
          measure={measure}
          folds
        />
        <Dimension
          title={t("breakdown.archetype")}
          parts={byMeasure(archetypes)}
          total={breakdown.total}
          measure={measure}
          folds
        />
      </div>
    </div>
  );
}

function Dimension({
  title,
  parts,
  total,
  measure,
  folds = false,
}: {
  title: string;
  parts: Part[];
  total: Tally;
  measure: Measure;
  /** Long dimensions: the first {@link SHOWN} parts, the rest on one line until shown. */
  folds?: boolean;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const go = useCollectionNavigation();
  const [expanded, setExpanded] = useState(false);
  const folded = folds && !expanded && parts.length > SHOWN + 1;
  const shown = folded ? parts.slice(0, SHOWN) : parts;
  const rest = folded ? parts.slice(SHOWN) : [];
  const restTally = rest.reduce<Tally>(
    (sum, p) => ({
      copies: sum.copies + p.tally.copies,
      rows: sum.rows + p.tally.rows,
      valueCents: sum.valueCents + p.tally.valueCents,
    }),
    { copies: 0, rows: 0, valueCents: 0 },
  );
  const largest = Math.max(
    1,
    ...shown.map((p) => amount(p.tally, measure)),
    folded ? amount(restTally, measure) : 0,
  );
  const whole = amount(total, measure);
  const percent = new Intl.NumberFormat(format.locale, { style: "percent", maximumFractionDigits: 0 });
  const id = useId();

  const line = ({
    key,
    label,
    tally,
    filter,
    name,
    others = false,
  }: Omit<Part, "name"> & { name?: string; /** The folded parts' line, lighter. */ others?: boolean }) => {
    const value = amount(tally, measure);
    return (
      <li
        key={key}
        className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_6rem_3rem] items-center gap-3 py-1"
      >
        {filter ? (
          <button
            type="button"
            className="flex min-w-0 items-baseline gap-2 text-left text-body hover:underline"
            title={t("breakdown.filterOn", { name })}
            onClick={() => go(filter)}
          >
            {label}
          </button>
        ) : (
          <span className="flex min-w-0 items-baseline gap-2 text-body">{label}</span>
        )}
        <div aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-sunken">
          <div
            className={cn(
              "h-full rounded-full",
              others ? "bg-primary/40" : "bg-primary",
              value > 0 && "min-w-1",
            )}
            style={{ width: `${(value / largest) * 100}%` }} /* style-check: allow — the value itself */
          />
        </div>
        <span className="text-right text-body-strong tabular-nums">
          {measure === "copies" ? format.number(value) : format.money(value)}
        </span>
        <span className="text-right text-caption text-fg-secondary tabular-nums">
          {!whole
            ? "—"
            : value > 0 && value / whole < 0.005
              ? t("breakdown.underOnePercent", { share: percent.format(0.01) })
              : percent.format(value / whole)}
        </span>
      </li>
    );
  };

  return (
    <section
      aria-labelledby={id}
      className="mb-3 flex break-inside-avoid flex-col gap-2 rounded-md border border-border bg-paper px-4 py-3"
    >
      <h2 id={id} className="text-body-strong">
        {title}
      </h2>
      <ul
        aria-label={t(measure === "copies" ? "breakdown.listCopies" : "breakdown.listValue", { title })}
        className="flex flex-col"
      >
        {shown.map(line)}
        {folded &&
          line({
            key: "rest",
            label: (
              <span className="truncate text-fg-secondary">
                {t("breakdown.others", { count: rest.length })}
              </span>
            ),
            tally: restTally,
            others: true,
          })}
      </ul>
      {folds && parts.length > SHOWN + 1 && (
        <button
          type="button"
          className="self-start text-caption text-primary-text hover:underline"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? t("breakdown.showFewer") : t("breakdown.showAll", { count: parts.length })}
        </button>
      )}
    </section>
  );
}

function StatsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-busy>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex flex-col gap-3 rounded-md border border-border bg-paper px-4 py-3">
          <Skeleton className="h-5 w-32" />
          {Array.from({ length: 5 }, (_, j) => (
            <Skeleton key={j} className="h-4 w-full" />
          ))}
        </div>
      ))}
    </div>
  );
}
