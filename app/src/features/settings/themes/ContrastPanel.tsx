import { ArrowRight, CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ThemeMode } from "@/bindings";
import { Alert } from "@/components/ui/misc";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";
import { adjustments, type AuditRow, type DerivedPalette, type ThemeSeeds } from "@/theme/derive";

const MODES: ThemeMode[] = ["dark", "light"];

/**
 * « Lisibilité (AA) »: the seven checks of the previewed mode on the palette as it will be saved
 * (retouches included), and the colours the derivation had to move to keep text readable.
 */
export function ContrastPanel({
  mode,
  onModeChange,
  audits,
  seeds,
  palette,
}: {
  mode: ThemeMode;
  onModeChange: (mode: ThemeMode) => void;
  audits: Record<ThemeMode, AuditRow[]>;
  seeds: ThemeSeeds;
  /** The derived palette of `mode`, before retouches: what the adjustments are about. */
  palette: DerivedPalette;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const ratio = new Intl.NumberFormat(format.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const moved = adjustments(seeds, palette);
  const modeLabel = t(`modes.${mode}`).toLowerCase();

  return (
    <section
      aria-labelledby="theme-audit-title"
      className="flex flex-col gap-3 rounded-md border border-border bg-surface-sunken p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="theme-audit-title" className="text-body-strong">
          {t("themeEditor.audit.title")}
        </h2>
        <div className="flex gap-1.5">
          {MODES.map((m) => {
            const ok = audits[m].filter((row) => row.ok).length;
            const all = ok === audits[m].length;
            return (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => onModeChange(m)}
                className={cn(
                  "inline-flex h-control-sm items-center gap-1.5 rounded-full border px-3 text-caption font-semibold",
                  mode === m
                    ? "border-primary/45 bg-primary/15 text-primary-text"
                    : "border-border text-fg-secondary hover:bg-surface-hover",
                )}
              >
                {all ? (
                  <CircleCheck aria-hidden className="size-3.5 text-success" />
                ) : (
                  <CircleAlert aria-hidden className="size-3.5 text-error" />
                )}
                {t("themeEditor.audit.modeChip", { mode: t(`modes.${m}`), ok, total: audits[m].length })}
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-caption text-fg-secondary">
        {t("themeEditor.audit.checkedIn", { mode: modeLabel })}
      </p>
      <ul className="flex flex-col gap-1.5">
        {audits[mode].map((row) => (
          <li key={row.key} className="flex items-center gap-3 text-body">
            {row.key === "border" ? (
              // A border is not text: shown as a frame in its colour.
              <span
                aria-hidden
                className="inline-flex h-6 w-9 shrink-0 rounded-sm border-2"
                style={{ borderColor: row.fg, backgroundColor: row.bg }} /* style-check: allow — pair */
              />
            ) : (
              <span
                aria-hidden
                className="inline-flex h-6 w-9 shrink-0 items-center justify-center rounded-sm border border-border text-caption font-semibold"
                style={{ color: row.fg, backgroundColor: row.bg }} /* style-check: allow — the pair checked */
              >
                Aa
              </span>
            )}
            <span className="min-w-0 flex-1">{t(`themeEditor.audit.labels.${row.key}`)}</span>
            <span className="font-mono text-caption tabular-nums">
              {t("themeEditor.audit.ratio", { ratio: ratio.format(row.ratio) })}
            </span>
            {row.ok ? (
              <span className="inline-flex w-24 items-center justify-end gap-1 text-caption font-semibold text-success">
                <CircleCheck aria-hidden className="size-3.5" />
                {t("themeEditor.audit.ok")}
              </span>
            ) : (
              <span className="inline-flex w-24 items-center justify-end gap-1 text-caption font-semibold text-error">
                <CircleAlert aria-hidden className="size-3.5" />
                {t("themeEditor.audit.failing")}
              </span>
            )}
          </li>
        ))}
      </ul>

      {moved.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <span className="text-caption font-semibold text-fg-secondary">{t("themeEditor.adjusted")}</span>
          <ul className="flex flex-col gap-2">
            {moved.map((adjustment) => (
              <li key={`${adjustment.seed}-${adjustment.usage}`} className="flex flex-col gap-1 text-caption">
                <span className="flex items-center gap-1.5 font-mono">
                  <Swatch colour={adjustment.from} />
                  {adjustment.from}
                  <ArrowRight aria-hidden className="size-3.5 text-fg-secondary" />
                  <Swatch colour={adjustment.to} />
                  {adjustment.to}
                </span>
                <span className="text-fg-secondary">
                  {adjustment.usage === "text"
                    ? t(`themeEditor.adjust.text.${adjustment.seed}.${adjustment.direction}`)
                    : t(`themeEditor.adjust.fill.${adjustment.seed}`)}
                </span>
              </li>
            ))}
          </ul>
          {moved.some((adjustment) => adjustment.strong) && (
            <Alert tone="warning" icon={<TriangleAlert aria-hidden className="size-4 text-warning" />}>
              {t("themeEditor.strong")}
            </Alert>
          )}
        </div>
      )}
    </section>
  );
}

function Swatch({ colour }: { colour: string }) {
  return (
    <span
      aria-hidden
      className="inline-block size-3.5 rounded-xs border border-border"
      style={{ backgroundColor: colour }} /* style-check: allow — the colour itself */
    />
  );
}
