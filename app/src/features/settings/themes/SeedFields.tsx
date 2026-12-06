import { useId } from "react";
import { useTranslation } from "react-i18next";
import { useSettings } from "@/api/queries";
import { Input } from "@/components/ui/field";
import { hexInput } from "@/features/settings/themes/input";
import { cn } from "@/lib/cn";
import { BUILTIN_SEEDS, type BuiltinThemeId, type Seed, type ThemeSeeds } from "@/theme/derive";
import { BUILTIN_THEMES, THEME_SWATCHES } from "@/theme/themes";

/**
 * One chosen colour: the native colour picker (48 px swatch), its label and use, and its code.
 * An invalid code is flagged and the preview keeps the last valid colour.
 */
export function SeedField({
  seed,
  text,
  colour,
  onChange,
}: {
  seed: Seed;
  text: string;
  /** The last valid colour, what the picker shows. */
  colour: string;
  onChange: (text: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const label = t(`themeEditor.seeds.${seed}`);
  const invalid = !/^#[0-9A-F]{6}$/.test(text);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3">
        <input
          type="color"
          value={colour.toLowerCase()}
          aria-label={t("themeEditor.picker", { name: label })}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          className="size-12 shrink-0 rounded-md border border-border bg-field p-0.5"
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <label htmlFor={`${id}-hex`} className="text-body-strong">
            {label}
          </label>
          <span id={`${id}-hint`} className="text-caption text-fg-secondary">
            {t(`themeEditor.seedHints.${seed}`)}
          </span>
        </div>
        <Input
          id={`${id}-hex`}
          value={text}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-hint ${id}-error` : `${id}-hint`}
          onChange={(event) => onChange(hexInput(event.target.value))}
          className="w-30 shrink-0 font-mono"
        />
      </div>
      {invalid && (
        <span id={`${id}-error`} role="alert" className="pl-15 text-caption text-error">
          {t("themeEditor.hexInvalid")}
        </span>
      )}
    </div>
  );
}

/** « Partir d'un thème »: the four colours of a built-in theme, the name left alone. */
export function StartFrom({
  seeds,
  onPick,
}: {
  seeds: Record<Seed, string>;
  onPick: (seeds: ThemeSeeds) => void;
}) {
  const { t } = useTranslation();
  const mode = useSettings().data?.mode ?? "dark";
  const same = (id: BuiltinThemeId) =>
    (Object.keys(BUILTIN_SEEDS[id]) as Seed[]).every((seed) => BUILTIN_SEEDS[id][seed] === seeds[seed]);
  return (
    <div role="group" aria-labelledby="theme-start-from" className="flex flex-col gap-2">
      <span id="theme-start-from" className="text-body-strong">
        {t("themeEditor.startFrom")}
      </span>
      <div className="grid grid-cols-2 gap-2">
        {BUILTIN_THEMES.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={same(id)}
            onClick={() => onPick(BUILTIN_SEEDS[id])}
            className={cn(
              "flex min-w-0 items-center gap-2 rounded-md border p-2 text-left text-body-strong",
              same(id) ? "border-border-active bg-primary/12" : "border-border hover:bg-surface-hover",
            )}
          >
            <span
              aria-hidden
              className="flex h-5 w-14 shrink-0 overflow-hidden rounded-sm"
              data-theme={id}
              data-mode={mode}
            >
              {THEME_SWATCHES.map((swatch) => (
                <span key={swatch} className={cn("flex-1", swatch)} />
              ))}
            </span>
            <span className="truncate">{t(`themes.${id}`)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
