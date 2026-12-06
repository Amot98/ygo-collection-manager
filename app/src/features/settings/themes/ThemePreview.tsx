import { CircleCheck, Coins, Plus, Search, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { CollectionRarity, Condition, Language, ThemeMode } from "@/bindings";
import {
  ConditionChip,
  LanguageTag,
  OwnershipBadge,
  PrintingDetails,
  RarityBadge,
} from "@/components/domain/chips";
import { ActiveFilterChip, FilterGroup, StatCard } from "@/components/domain/layout";
import { Price } from "@/components/domain/price";
import { Logo } from "@/components/layout/Logo";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { PillGroup, SegmentedGroup } from "@/components/ui/toggle-group";
import { RARITY_CODE } from "@/domain/vocabulary";
import { useFormat } from "@/lib/format";
import { paletteVars, type DerivedPalette } from "@/theme/derive";

/** The application drawn at this width, then scaled down to the column. */
const APP_WIDTH = 1320;

type Row = {
  name: string;
  set: string;
  rarity: CollectionRarity;
  language: Language;
  condition: Condition;
  firstEdition: boolean;
  quantity: number;
  cents: number;
};

/** Fixed sample rows: the preview never asks the core for anything. */
const ROWS: Row[] = [
  {
    name: "Dark Magician",
    set: "LOB-EN005",
    rarity: "ULTRA_RARE",
    language: "EN",
    condition: "NM",
    firstEdition: true,
    quantity: 2,
    cents: 4850,
  },
  {
    name: "Blue-Eyes White Dragon",
    set: "SDK-001",
    rarity: "ULTRA_RARE",
    language: "EN",
    condition: "LP",
    firstEdition: false,
    quantity: 1,
    cents: 6200,
  },
  {
    name: "Ash Blossom & Joyous Spring",
    set: "MACR-EN036",
    rarity: "SECRET_RARE",
    language: "EN",
    condition: "NM",
    firstEdition: true,
    quantity: 3,
    cents: 2140,
  },
  {
    name: "Dark Magician",
    set: "LOB-F005",
    rarity: "ULTRA_RARE",
    language: "FR",
    condition: "EX",
    firstEdition: false,
    quantity: 1,
    cents: 3100,
  },
];

const noop = () => undefined;

/**
 * The theme being edited, on the real components: a miniature of the application and, at full
 * size, the controls and chips that carry colour. It sits in its own scope of palette
 * variables, so the editor around it keeps the active theme; it is `inert` (no focus, no click).
 */
export function ThemePreview({
  palette,
  mode,
  onModeChange,
}: {
  palette: DerivedPalette;
  mode: ThemeMode;
  onModeChange: (mode: ThemeMode) => void;
}) {
  const { t } = useTranslation();
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setScale(Math.min(1, entry.contentRect.width / APP_WIDTH));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <section aria-labelledby="theme-preview-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <h2 id="theme-preview-title" className="font-display text-h3">
            {t("themeEditor.preview")}
          </h2>
          <span className="text-caption text-fg-secondary">{t("themeEditor.previewHint")}</span>
        </div>
        <SegmentedGroup<ThemeMode>
          label={t("themeEditor.previewMode")}
          value={mode}
          onValueChange={onModeChange}
          options={[
            { value: "dark", label: t("modes.dark") },
            { value: "light", label: t("modes.light") },
          ]}
        />
      </div>

      <div
        inert
        data-theme-preview
        aria-label={t("themeEditor.previewApp")}
        className="flex flex-col gap-4 rounded-lg border border-border bg-background p-3 text-fg"
        style={
          paletteVars(palette, mode) as CSSProperties
        } /* style-check: allow — the palette being edited */
      >
        <div ref={frame} className="overflow-hidden rounded-md border border-border">
          <div style={{ zoom: scale }} /* style-check: allow — follows the column's measured width */>
            <MiniApp />
          </div>
        </div>
        <Samples />
      </div>
    </section>
  );
}

/** Sidebar with two filter groups, top bar, stats, toolbar and four rows. */
function MiniApp() {
  const { t } = useTranslation();
  const format = useFormat();
  return (
    <div className="flex h-preview-app-h w-preview-app-w bg-background text-fg">
      <aside className="flex w-sidebar shrink-0 flex-col border-r border-border bg-paper">
        <div className="flex flex-col gap-4 px-5 pt-4 pb-2">
          <div className="flex items-center gap-3">
            <Logo />
            <div className="flex flex-col">
              <span className="font-display text-h2 leading-none">{t("app.name")}</span>
              <span className="text-caption text-fg-secondary">{t("app.tagline")}</span>
            </div>
          </div>
          <div className="flex gap-1 rounded-md border border-border bg-surface-sunken p-1">
            <span className="flex flex-1 flex-col rounded-sm border border-border bg-surface-elevated px-2 py-2 shadow-e2">
              <span className="text-body-strong">{t("nav.collection")}</span>
              <span className="font-mono text-caption text-fg-secondary">1 284</span>
            </span>
            <span className="flex flex-1 flex-col px-2 py-2 text-fg-secondary">
              <span className="text-body-strong">{t("nav.database")}</span>
              <span className="font-mono text-caption">12 873</span>
            </span>
          </div>
        </div>
        <div className="flex flex-1 flex-col px-5">
          <span className="pt-2 text-overline text-fg-secondary uppercase">{t("nav.filtersAndSort")}</span>
          <FilterGroup title={t("filters.rarity")} count={2}>
            <PillGroup<CollectionRarity>
              label={t("filters.rarity")}
              value={["ULTRA_RARE", "SECRET_RARE"]}
              onValueChange={noop}
              options={(["ULTRA_RARE", "SECRET_RARE", "SUPER_RARE", "RARE"] as const).map((value) => ({
                value,
                label: RARITY_CODE[value],
              }))}
            />
          </FilterGroup>
          <FilterGroup title={t("filters.condition")} count={1}>
            <PillGroup<Condition>
              label={t("filters.condition")}
              value={["NM"]}
              onValueChange={noop}
              options={(["MT", "NM", "EX", "GD", "LP"] as const).map((value) => ({ value, label: value }))}
            />
          </FilterGroup>
        </div>
        <div className="flex flex-col gap-1 border-t border-border p-3 text-body-strong text-fg-secondary">
          <span className="px-3 py-2">{t("nav.settings")}</span>
          <span className="px-3 py-2">{t("nav.help")}</span>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-topbar shrink-0 items-center gap-4 border-b border-border bg-background px-8">
          <span className="flex h-control-md flex-1 items-center gap-2 rounded-sm border border-border bg-field px-3 text-body text-fg-secondary">
            <Search aria-hidden className="size-4" />
            {t("topbar.searchCollection")}
          </span>
          <Button size="lg">
            <Plus aria-hidden className="size-5" />
            {t("topbar.addCard")}
          </Button>
        </header>
        <div className="flex flex-col gap-4 px-8 py-6">
          <div className="grid grid-cols-[1.7fr_1fr_1fr] gap-4">
            <StatCard
              dominant
              icon={<Coins aria-hidden className="size-6" />}
              label={t("stats.estimatedValue")}
              value={format.money(1_248_050)}
              hint={t("stats.estimatedHint", { date: format.date("2026-11-28T00:00:00Z") })}
            />
            <StatCard label={t("stats.cards")} value={format.number(1284)} hint={t("stats.cardsHint")} />
            <StatCard
              label={t("stats.results")}
              value={format.number(312)}
              hint={t("stats.resultsHint", { count: 3 })}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-body-strong">
              {t("toolbar.results", { count: 312, formatted: format.number(312) })}
            </span>
            <ActiveFilterChip label={t("filters.rarity")} value="UR, ScR" onRemove={noop} />
            <ActiveFilterChip label={t("filters.condition")} value="NM" onRemove={noop} />
            <span className="flex-1" />
            <SegmentedGroup
              label={t("toolbar.view")}
              value="table"
              onValueChange={noop}
              options={[
                { value: "table", label: t("toolbar.table") },
                { value: "gallery", label: t("toolbar.gallery") },
              ]}
            />
          </div>
          <table className="w-full overflow-hidden rounded-md border border-border bg-paper text-left text-body">
            <thead className="bg-surface text-caption text-fg-secondary">
              <tr>
                <th className="px-4 py-2 font-semibold">{t("table.card")}</th>
                <th className="px-4 py-2 font-semibold">{t("table.printing")}</th>
                <th className="px-4 py-2 font-semibold">{t("table.details")}</th>
                <th className="px-4 py-2 text-right font-semibold">{t("table.quantity")}</th>
                <th className="px-4 py-2 text-right font-semibold">{t("table.price")}</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row, index) => (
                <tr
                  key={row.set}
                  className={index === 0 ? "border-t border-border bg-primary/12" : "border-t border-border"}
                >
                  <td className="px-4 py-3 text-body-strong">{row.name}</td>
                  <td className="px-4 py-3 font-mono text-caption text-fg-secondary">{row.set}</td>
                  <td className="px-4 py-3">
                    <PrintingDetails
                      rarity={row.rarity}
                      language={row.language}
                      condition={row.condition}
                      firstEdition={row.firstEdition}
                    />
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">×{row.quantity}</td>
                  <td className="px-4 py-3 text-right">
                    <Price cents={row.cents} accent />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** At full size: buttons, an active filter, badges, chips, a toast and an alert. */
function Samples() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button>{t("topbar.addCard")}</Button>
        <Button variant="outlined">{t("collectionSettings.exportButton")}</Button>
        <Button variant="text">{t("states.retry")}</Button>
        <PillGroup<CollectionRarity>
          label={t("filters.rarity")}
          value={["ULTRA_RARE"]}
          onValueChange={noop}
          options={[{ value: "ULTRA_RARE", label: RARITY_CODE.ULTRA_RARE }]}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <RarityBadge rarity="ULTRA_RARE" />
        <RarityBadge rarity="SECRET_RARE" />
        <ConditionChip condition="NM" />
        <LanguageTag language="FR" />
        <OwnershipBadge owned={2} />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-64 items-center gap-3 rounded-md border border-border bg-surface-elevated px-4 py-3 shadow-e2">
          <CircleCheck aria-hidden className="size-5 text-success" />
          <div className="flex flex-col">
            <span className="text-body-strong">{t("themeEditor.previewToast")}</span>
            <span className="text-caption text-fg-secondary">Dark Magician · ×2</span>
          </div>
          <span className="ml-auto rounded-sm bg-primary/15 px-2 py-1 text-caption font-semibold text-primary-text">
            {t("toasts.undo")}
          </span>
        </div>
        <Alert
          tone="warning"
          icon={<TriangleAlert aria-hidden className="size-4 text-warning" />}
          title={t("themeEditor.previewAlert")}
          className="min-w-64 flex-1"
        >
          {t("themeEditor.previewAlertBody")}
        </Alert>
      </div>
    </div>
  );
}
