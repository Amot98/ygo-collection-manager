import { ChartBar, ChartColumn, ChartPie } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type {
  ChartKind,
  CollectionBreakdown_Serialize as CollectionBreakdown,
  StatsCharts_Serialize as StatsCharts,
  Tally,
} from "@/bindings";
import { useSettings, useUpdateSettings } from "@/api/queries";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { RARITY_CODE } from "@/domain/vocabulary";
import { useCollectionNavigation } from "@/features/collection/navigation";
import type { CollectionSearch } from "@/features/collection/search";
import { cn } from "@/lib/cn";
import { useFormat } from "@/lib/format";

export type Measure = "copies" | "value";
type Statistic = keyof StatsCharts;

/** Bars and columns: sets and archetypes shown before the rest is folded into one line. */
const SHOWN = 8;
/** A ring has as many colours as `domain.chart`: past them, the smallest parts fold. */
const SLICES = 8;
const DEFAULT_CHARTS: StatsCharts = {
  rarity: "bars",
  language: "bars",
  condition: "bars",
  set: "bars",
  archetype: "bars",
};
const KINDS: { kind: ChartKind; icon: typeof ChartBar }[] = [
  { kind: "bars", icon: ChartBar },
  { kind: "columns", icon: ChartColumn },
  { kind: "pie", icon: ChartPie },
];
/** `domain.chart`, in order: written out so Tailwind sees each class. */
const SLICE_STROKE = [
  "stroke-chart-1",
  "stroke-chart-2",
  "stroke-chart-3",
  "stroke-chart-4",
  "stroke-chart-5",
  "stroke-chart-6",
  "stroke-chart-7",
  "stroke-chart-8",
];
const SLICE_FILL = [
  "bg-chart-1",
  "bg-chart-2",
  "bg-chart-3",
  "bg-chart-4",
  "bg-chart-5",
  "bg-chart-6",
  "bg-chart-7",
  "bg-chart-8",
];

type Part = {
  key: string;
  label: ReactNode;
  /** What a column shows under itself: a code, or the name cut short. */
  short: string;
  /** Its full name: the title, the screen reader's text, « filter on ». */
  name: string;
  tally: Tally;
  /** Narrows the collection to this part; absent for a part no filter can name. */
  filter?: (search: CollectionSearch) => CollectionSearch;
  /** The folded parts' line, drawn lighter. */
  others?: boolean;
};

const amount = (tally: Tally, measure: Measure) => (measure === "copies" ? tally.copies : tally.valueCents);
const sum = (parts: Part[]): Tally =>
  parts.reduce<Tally>(
    (total, p) => ({
      copies: total.copies + p.tally.copies,
      rows: total.rows + p.tally.rows,
      valueCents: total.valueCents + p.tally.valueCents,
    }),
    { copies: 0, rows: 0, valueCents: 0 },
  );

/**
 * Ma collection, in statistics (D18): how the copies a search matches divide up by rarity,
 * language, condition, set and archetype, counted in copies or in estimated value. Each statistic
 * is drawn as bars, columns or a ring, as the user chose (kept in the preferences); each part
 * narrows the collection to it.
 */
export function CollectionStats({
  breakdown,
  filtered,
}: {
  breakdown: CollectionBreakdown | undefined;
  filtered: boolean;
}) {
  const { t } = useTranslation();
  const settings = useSettings();
  const updateSettings = useUpdateSettings();
  const [measure, setMeasure] = useState<Measure>("copies");
  if (!breakdown) return <StatsSkeleton />;

  const charts = { ...DEFAULT_CHARTS, ...settings.data?.statsCharts };
  const choose = (statistic: Statistic) => (kind: ChartKind) =>
    updateSettings.mutate({ statsCharts: { ...charts, [statistic]: kind } });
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
    short: RARITY_CODE[rarity],
    name: t(`rarities.${rarity}`),
    tally,
    filter: rarity === "UNKNOWN" ? undefined : (s) => ({ ...s, rarity: [rarity] }),
  }));
  const languages: Part[] = breakdown.languages.map(({ language, ...tally }) => ({
    key: language,
    label: vocabulary(language, t(`languages.${language}`)),
    short: language,
    name: t(`languages.${language}`),
    tally,
    filter: (s) => ({ ...s, language: [language] }),
  }));
  const conditions: Part[] = breakdown.conditions.map(({ condition, ...tally }) => ({
    key: condition,
    label: vocabulary(condition, t(`conditions.${condition}`)),
    short: condition,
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
    short: code,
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
    short: archetype ?? t("breakdown.noArchetype"),
    name: archetype ?? t("breakdown.noArchetype"),
    tally,
    filter: archetype ? (s) => ({ ...s, archetype: [archetype] }) : undefined,
  }));

  const dimension = (statistic: Statistic, parts: Part[], folds = false) => (
    <Dimension
      key={statistic}
      title={t(`breakdown.${statistic}`)}
      parts={parts}
      total={breakdown.total}
      measure={measure}
      folds={folds}
      kind={charts[statistic]}
      onKind={choose(statistic)}
    />
  );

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
        {dimension("rarity", rarities)}
        {dimension("language", languages)}
        {dimension("condition", conditions)}
        {dimension("set", byMeasure(sets), true)}
        {dimension("archetype", byMeasure(archetypes), true)}
      </div>
    </div>
  );
}

function Dimension({
  title,
  parts,
  total,
  measure,
  folds,
  kind,
  onKind,
}: {
  title: string;
  parts: Part[];
  total: Tally;
  measure: Measure;
  /** Long dimensions: as bars or columns, the first {@link SHOWN} parts, the rest on one line
   * until shown. */
  folds: boolean;
  kind: ChartKind;
  onKind: (kind: ChartKind) => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();

  const foldable = kind !== "pie" && folds && parts.length > SHOWN + 1;
  let lines: Part[];
  if (kind === "pie" && parts.length > SLICES) {
    // The largest parts keep their colour, in the panel's order; the rest is one grey slice.
    const kept = new Set(
      [...parts]
        .sort((a, b) => amount(b.tally, measure) - amount(a.tally, measure))
        .slice(0, SLICES - 1)
        .map((p) => p.key),
    );
    lines = [...parts.filter((p) => kept.has(p.key)), others(parts.filter((p) => !kept.has(p.key)))];
  } else if (foldable && !expanded) {
    lines = [...parts.slice(0, SHOWN), others(parts.slice(SHOWN))];
  } else lines = parts;

  function others(rest: Part[]): Part {
    const label = t("breakdown.others", { count: rest.length });
    return {
      key: "others",
      label: <span className="truncate text-fg-secondary">{label}</span>,
      short: label,
      name: label,
      tally: sum(rest),
      others: true,
    };
  }

  const chart = {
    lines,
    total,
    measure,
    listLabel: t(measure === "copies" ? "breakdown.listCopies" : "breakdown.listValue", { title }),
  };
  return (
    <section
      aria-labelledby={id}
      className="mb-3 flex break-inside-avoid flex-col gap-2 rounded-md border border-border bg-paper px-4 py-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={id} className="text-body-strong">
          {title}
        </h2>
        <div role="group" aria-label={t("breakdown.chartOf", { title })} className="flex gap-0.5">
          {KINDS.map(({ kind: k, icon: Icon }) => (
            <IconButton
              key={k}
              size="sm"
              label={t(`breakdown.kinds.${k}`)}
              aria-pressed={kind === k}
              className={cn(kind === k && "bg-primary/18 text-primary-text hover:text-primary-text")}
              onClick={() => onKind(k)}
            >
              <Icon aria-hidden className="size-4" />
            </IconButton>
          ))}
        </div>
      </div>
      {kind === "bars" && <Bars {...chart} />}
      {kind === "columns" && <Columns {...chart} />}
      {kind === "pie" && <Ring {...chart} />}
      {foldable && (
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

type ChartProps = { lines: Part[]; total: Tally; measure: Measure; listLabel: string };

/** Amounts and shares as the charts write them. */
function useFigures(measure: Measure, total: Tally) {
  const { t } = useTranslation();
  const format = useFormat();
  const go = useCollectionNavigation();
  const whole = amount(total, measure);
  const percent = new Intl.NumberFormat(format.locale, { style: "percent", maximumFractionDigits: 0 });
  return {
    go,
    amount: (value: number) => (measure === "copies" ? format.number(value) : format.money(value)),
    share: (value: number) =>
      !whole
        ? "—"
        : value > 0 && value / whole < 0.005
          ? t("breakdown.underOnePercent", { share: percent.format(0.01) })
          : percent.format(value / whole),
  };
}

/** A part's name: a button that narrows the collection to it, or plain text. */
function PartName({ part, className }: { part: Part; className?: string }) {
  const { t } = useTranslation();
  const go = useCollectionNavigation();
  const { filter } = part;
  return filter ? (
    <button
      type="button"
      className={cn("flex min-w-0 items-baseline gap-2 text-left text-body hover:underline", className)}
      title={t("breakdown.filterOn", { name: part.name })}
      onClick={() => go(filter)}
    >
      {part.label}
    </button>
  ) : (
    <span className={cn("flex min-w-0 items-baseline gap-2 text-body", className)}>{part.label}</span>
  );
}

/** One line per part: name, a bar scaled to the largest, amount, share. */
function Bars({ lines, total, measure, listLabel }: ChartProps) {
  const figures = useFigures(measure, total);
  const largest = Math.max(1, ...lines.map((p) => amount(p.tally, measure)));
  return (
    <ul aria-label={listLabel} className="flex flex-col">
      {lines.map((part) => {
        const value = amount(part.tally, measure);
        return (
          <li
            key={part.key}
            className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_6rem_3rem] items-center gap-3 py-1"
          >
            <PartName part={part} />
            <div aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-sunken">
              <div
                className={cn(
                  "h-full rounded-full",
                  part.others ? "bg-primary/40" : "bg-primary",
                  value > 0 && "min-w-1",
                )}
                style={{ width: `${(value / largest) * 100}%` }} /* style-check: allow — the value itself */
              />
            </div>
            <span className="text-right text-body-strong tabular-nums">{figures.amount(value)}</span>
            <span className="text-right text-caption text-fg-secondary tabular-nums">
              {figures.share(value)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Columns side by side, the share above each, the code under it; the rest in the title. */
function Columns({ lines, total, measure, listLabel }: ChartProps) {
  const figures = useFigures(measure, total);
  const largest = Math.max(1, ...lines.map((p) => amount(p.tally, measure)));
  return (
    <ul aria-label={listLabel} className="flex h-56 items-stretch gap-1.5 pt-1">
      {lines.map((part) => {
        const value = amount(part.tally, measure);
        const title = `${part.name} · ${figures.amount(value)} · ${figures.share(value)}`;
        const short = (
          <>
            <span aria-hidden className="truncate">
              {part.short}
            </span>
            <span className="sr-only">
              {part.name}, {figures.amount(value)}, {figures.share(value)}
            </span>
          </>
        );
        const { filter } = part;
        return (
          <li key={part.key} title={title} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span aria-hidden className="max-w-full truncate text-caption text-fg-secondary tabular-nums">
              {figures.share(value)}
            </span>
            <div aria-hidden className="relative w-full flex-1">
              <div
                className={cn(
                  "absolute inset-x-0 bottom-0 mx-auto max-w-10 rounded-t-sm",
                  part.others ? "bg-primary/40" : "bg-primary",
                  value > 0 && "min-h-1",
                )}
                style={{ height: `${(value / largest) * 100}%` }} /* style-check: allow — the value itself */
              />
            </div>
            <span aria-hidden className="max-w-full truncate text-caption font-semibold tabular-nums">
              {figures.amount(value)}
            </span>
            {filter ? (
              <button
                type="button"
                className="flex max-w-full min-w-0 font-mono text-code text-fg-secondary hover:text-fg hover:underline"
                onClick={() => figures.go(filter)}
              >
                {short}
              </button>
            ) : (
              <span className="flex max-w-full min-w-0 font-mono text-code text-fg-secondary">{short}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const RADIUS = 60;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** The surface's gap between two slices, along the ring. */
const GAP = 2;

/** A ring divided into the parts (at most {@link SLICES}), the total in its middle, its legend
 * beside it carrying every name and figure. */
function Ring({ lines, total, measure, listLabel }: ChartProps) {
  const { t } = useTranslation();
  const figures = useFigures(measure, total);
  const [hovered, setHovered] = useState<string | null>(null);
  const whole = lines.reduce((s, p) => s + amount(p.tally, measure), 0);
  const drawn = lines.filter((p) => amount(p.tally, measure) > 0);
  const lengths = drawn.map((part) => (amount(part.tally, measure) / whole) * CIRCUMFERENCE);
  const slices = drawn.map((part, i) => ({
    part,
    value: amount(part.tally, measure),
    length: lengths[i] ?? 0,
    start: lengths.slice(0, i).reduce((s, l) => s + l, 0),
  }));
  /** Colours follow the panel's order, the folded rest in grey. */
  const slot = (part: Part) => (part.others ? null : lines.indexOf(part) % SLICES);
  const stroke = (part: Part) => SLICE_STROKE[slot(part) ?? -1] ?? "stroke-chart-other";
  const fill = (part: Part) => SLICE_FILL[slot(part) ?? -1] ?? "bg-chart-other";

  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 160 160" className="size-40 shrink-0" aria-hidden>
        <circle cx="80" cy="80" r={RADIUS} fill="none" strokeWidth="26" className="stroke-surface-sunken" />
        {slices.map(({ part, value, length, start: offset }) => (
          <circle
            key={part.key}
            cx="80"
            cy="80"
            r={RADIUS}
            fill="none"
            strokeWidth="26"
            transform="rotate(-90 80 80)"
            strokeDasharray={`${Math.max(length - (slices.length > 1 ? GAP : 0), 0.5)} ${CIRCUMFERENCE}`}
            strokeDashoffset={-offset}
            className={cn(
              stroke(part),
              "transition-opacity",
              hovered && hovered !== part.key && "opacity-35",
            )}
            onMouseEnter={() => setHovered(part.key)}
            onMouseLeave={() => setHovered(null)}
          >
            <title>{`${part.name} · ${figures.amount(value)} · ${figures.share(value)}`}</title>
          </circle>
        ))}
        <text x="80" y="76" textAnchor="middle" className="fill-fg-secondary text-caption">
          {t("breakdown.ringTotal")}
        </text>
        <text x="80" y="96" textAnchor="middle" className="fill-fg text-body-strong tabular-nums">
          {figures.amount(amount(total, measure))}
        </text>
      </svg>
      <ul aria-label={listLabel} className="flex min-w-0 flex-1 flex-col">
        {lines.map((part) => {
          const value = amount(part.tally, measure);
          return (
            <li
              key={part.key}
              onMouseEnter={() => setHovered(part.key)}
              onMouseLeave={() => setHovered(null)}
              className={cn(
                "grid grid-cols-[auto_minmax(0,1fr)_6rem_3rem] items-center gap-2 rounded-sm px-1 py-0.5",
                hovered === part.key && "bg-surface-hover",
              )}
            >
              <span aria-hidden className={cn("size-3 rounded-sm", fill(part))} />
              <PartName part={part} />
              <span className="text-right text-body-strong tabular-nums">{figures.amount(value)}</span>
              <span className="text-right text-caption text-fg-secondary tabular-nums">
                {figures.share(value)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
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
