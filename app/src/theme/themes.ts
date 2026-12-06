import { useTranslation } from "react-i18next";
import type {
  CustomTheme_Serialize as CustomTheme,
  ThemeLibrary_Serialize as ThemeLibrary,
  ThemeMode,
} from "@/bindings";
import { useThemeLibrary } from "@/api/queries";
import { resources } from "@/i18n";
import {
  BUILTIN_SEEDS,
  builtinPalette,
  customPalette,
  type DerivedPalette,
  type ThemeOverrides,
  type ThemeSeeds,
} from "@/theme/derive";
import { availableThemes, isBuiltinTheme, type BuiltinThemeId } from "@/theme/library";

export { BUILTIN_THEMES, availableThemes, isBuiltinTheme } from "@/theme/library";

/**
 * The theme registry: the built-in themes (code: exact palettes in tokens.json, names in both
 * languages — unless the user edited one, which the core then stores like their own), then the
 * user's themes (the core: a name, four seeds, retouches). Built-in themes the user removed are
 * left out.
 */
export const DEFAULT_THEME: BuiltinThemeId = "darkMagician";

export const THEME_NAME_MAX = 32;

export type ThemeEntry = {
  id: string;
  name: string;
  kind: "builtin" | "custom";
  seeds: ThemeSeeds;
  overrides?: ThemeOverrides;
  /** The stored record: the user's themes, and built-in ones they edited. */
  theme?: CustomTheme;
};

/** A built-in theme's own names, in every interface language. */
export function builtinNames(id: BuiltinThemeId): string[] {
  return Object.values(resources).map(({ translation }) => translation.themes[id]);
}

/** A theme's palette in a mode: a built-in theme whose colours were never changed (at most
 * renamed) keeps its exact palette; any other is derived from its seeds and retouches. */
export function paletteOf(
  entry: Pick<ThemeEntry, "id" | "seeds" | "overrides">,
  mode: ThemeMode,
): DerivedPalette {
  return isBuiltinTheme(entry.id) && asShipped(entry.id, entry)
    ? builtinPalette(entry.id, mode)
    : customPalette(entry, mode);
}

/** Are these the colours a built-in theme ships with, without retouches? */
export function asShipped(
  id: BuiltinThemeId,
  theme: { seeds: ThemeSeeds; overrides?: ThemeOverrides },
): boolean {
  const seeds = BUILTIN_SEEDS[id];
  const retouched =
    Object.keys(theme.overrides?.dark ?? {}).length + Object.keys(theme.overrides?.light ?? {}).length;
  return (
    retouched === 0 && (Object.keys(seeds) as (keyof ThemeSeeds)[]).every((k) => seeds[k] === theme.seeds[k])
  );
}

/** The themes that can be shown, in list order. `translate` names built-in themes. */
export function themeEntries(
  library: ThemeLibrary | undefined,
  translate: (id: BuiltinThemeId) => string,
): ThemeEntry[] {
  const stored = new Map((library?.themes ?? []).map((theme) => [theme.id, theme]));
  return availableThemes(library).map((id) => {
    const theme = stored.get(id);
    if (isBuiltinTheme(id)) {
      // Kept under one of its own names, an edited built-in theme still follows the language.
      const name = theme && !builtinNames(id).includes(theme.name) ? theme.name : translate(id);
      return theme
        ? { id, name, kind: "builtin", seeds: theme.seeds, overrides: theme.overrides, theme }
        : { id, name, kind: "builtin", seeds: BUILTIN_SEEDS[id] };
    }
    // `availableThemes` only lists stored ids besides the built-in ones.
    const own = theme as CustomTheme;
    return { id, name: own.name, kind: "custom", seeds: own.seeds, overrides: own.overrides, theme: own };
  });
}

/** Every theme that can be shown, and the state of the library's query. */
export function useThemeRegistry() {
  const { t } = useTranslation();
  const library = useThemeLibrary();
  return { themes: themeEntries(library.data, (id) => t(`themes.${id}`)), library };
}

/** Names a theme may not take, compared without case: every built-in name in every interface
 * language but the theme's own (the core refuses the same), and the other stored themes. */
export function takenNames(library: ThemeLibrary | undefined, except?: string): Set<string> {
  const names = (["darkMagician", "blueEyes"] as const)
    .filter((id) => id !== except)
    .flatMap((id) => builtinNames(id));
  for (const theme of library?.themes ?? []) if (theme.id !== except) names.push(theme.name);
  return new Set(names.map((name) => name.toLowerCase()));
}

/** « Écarlate (copie) », then « Écarlate (copie 2) »…, kept within the name limit. */
export function copyName(
  name: string,
  taken: Set<string>,
  format: (base: string, n: number) => string,
): string {
  for (let n = 1; ; n++) {
    let base = name;
    let candidate = format(base, n);
    while ([...candidate].length > THEME_NAME_MAX && base.length > 1) {
      base = [...base].slice(0, -1).join("").trimEnd();
      candidate = format(`${base}…`, n);
    }
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** The four shades a theme card previews. */
export const THEME_SWATCHES = ["bg-background", "bg-primary", "bg-secondary", "bg-accent"] as const;
