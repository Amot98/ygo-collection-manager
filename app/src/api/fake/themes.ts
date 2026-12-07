/**
 * Themes in memory, with the core's rules (`crates/ygo-core/src/themes.rs`): names unique
 * whatever the case, built-in names reserved for their own theme; colours `#RRGGBB` stored in
 * capitals; only the theme tokens may be retouched; built-in themes can be edited, removed and
 * put back; the last theme cannot be deleted.
 */
import type {
  CustomTheme_Serialize as CustomTheme,
  ThemeInput_Deserialize as ThemeInput,
  ThemeLibrary_Serialize as ThemeLibrary,
  ThemeOverrides_Deserialize as Overrides,
} from "@/bindings";
import { CoreError } from "@/api/core";
import { TOKEN_PATHS, normalizeHex } from "@/theme/derive";

export const BUILTIN_THEME_IDS = ["darkMagician", "blueEyes"];
const BUILTIN_NAMES: Record<string, string[]> = {
  darkMagician: ["Magicien Sombre", "Dark Magician"],
  blueEyes: ["Dragon Blanc aux Yeux Bleus", "Blue-Eyes White Dragon"],
};
const isBuiltin = (id: string) => BUILTIN_THEME_IDS.includes(id);

/** The sample custom theme of the simulated core: its pale accent shows an automatic adjustment. */
export const SAMPLE_THEMES: CustomTheme[] = [
  {
    id: "0193a3c4-5d6e-7f80-9a1b-2c3d4e5f6a7b",
    name: "Écarlate",
    seeds: { primary: "#C8323C", secondary: "#8A4B2E", accent: "#F2D25C", neutral: "#2A1416" }, // style-check: allow — a user's stored colours
    overrides: { dark: {}, light: {} },
    createdAt: "2026-11-20T18:00:00.000000Z",
    updatedAt: "2026-11-30T09:15:00.000000Z",
  },
];

const invalid = (fields: CoreError["fields"]) =>
  new CoreError({ code: "VALIDATION", message: "Invalid theme", fields });
const notFound = () =>
  new CoreError({ code: "NOT_FOUND", message: "This theme no longer exists", fields: [] });

export class FakeThemes {
  private themes: CustomTheme[];
  private removed: string[] = [];

  constructor(
    initial: CustomTheme[],
    private readonly clock: () => string,
  ) {
    this.themes = structuredClone(initial);
  }

  list(): ThemeLibrary {
    return { themes: this.themes, removedBuiltins: this.removed };
  }

  /** Replaces the whole library (importing a settings file; the real core checks every theme). */
  replace(library: ThemeLibrary): void {
    this.themes = structuredClone(library.themes);
    this.removed = [...library.removedBuiltins];
  }

  /** The ids that can be shown, in list order. */
  available(): string[] {
    return [
      ...BUILTIN_THEME_IDS.filter((id) => !this.removed.includes(id)),
      ...this.themes.filter((t) => !isBuiltin(t.id)).map((t) => t.id),
    ];
  }

  exists(id: string): boolean {
    return this.available().includes(id);
  }

  create(input: ThemeInput): CustomTheme {
    const at = this.clock();
    const theme = { id: crypto.randomUUID(), ...this.validate(input), createdAt: at, updatedAt: at };
    this.themes.push(theme);
    return theme;
  }

  update(id: string, input: ThemeInput): CustomTheme {
    if (!this.exists(id)) throw notFound();
    const valid = this.validate(input, id);
    const at = this.clock();
    let theme = this.themes.find((t) => t.id === id);
    if (!theme) {
      theme = { id, ...valid, createdAt: at, updatedAt: at };
      this.themes.push(theme);
    }
    Object.assign(theme, valid, { updatedAt: at });
    return theme;
  }

  /** Deletes; returns the record (null for an untouched built-in theme) and where the
   * preference goes if it pointed here. */
  delete(id: string): { record: CustomTheme | null; fallback: string } {
    const available = this.available();
    if (!available.includes(id)) throw notFound();
    if (available.length === 1) throw invalid([{ path: "id", code: "last_theme" }]);
    const record = this.themes.find((t) => t.id === id) ?? null;
    this.themes = this.themes.filter((t) => t.id !== id);
    if (isBuiltin(id)) this.removed.push(id);
    return { record, fallback: this.available()[0] ?? "darkMagician" };
  }

  restore(theme: CustomTheme): CustomTheme {
    if (this.exists(theme.id)) throw invalid([{ path: "id", code: "taken" }]);
    const restored = { ...theme, ...this.validate(theme, theme.id) };
    this.removed = this.removed.filter((id) => id !== theme.id);
    this.themes = this.themes.filter((t) => t.id !== theme.id);
    this.themes.push(restored);
    this.themes.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return restored;
  }

  resetBuiltin(id: string): null {
    if (!isBuiltin(id)) throw notFound();
    this.removed = this.removed.filter((r) => r !== id);
    this.themes = this.themes.filter((t) => t.id !== id);
    return null;
  }

  private validate(input: ThemeInput, except?: string): Pick<CustomTheme, "name" | "seeds" | "overrides"> {
    const fields: CoreError["fields"] = [];
    const name = input.name.trim();
    const folded = name.toLowerCase();
    if (!name) fields.push({ path: "name", code: "required" });
    else if ([...name].length > 32) fields.push({ path: "name", code: "max_length" });
    else if (
      Object.entries(BUILTIN_NAMES)
        .filter(([id]) => id !== except)
        .some(([, names]) => names.some((n) => n.toLowerCase() === folded)) ||
      this.themes.some((t) => t.id !== except && t.name.toLowerCase() === folded)
    )
      fields.push({ path: "name", code: "taken" });

    const seed = (key: keyof ThemeInput["seeds"]) => {
      const value = input.seeds[key].startsWith("#") ? normalizeHex(input.seeds[key]) : null;
      if (!value) fields.push({ path: `seeds.${key}`, code: "invalid", value: input.seeds[key] });
      return value ?? "";
    };
    const seeds = {
      primary: seed("primary"),
      secondary: seed("secondary"),
      accent: seed("accent"),
      neutral: seed("neutral"),
    };

    const mode = (key: keyof Overrides) => {
      const kept: Record<string, string> = {};
      for (const [token, value] of Object.entries(input.overrides?.[key] ?? {})) {
        const hex = value?.startsWith("#") ? normalizeHex(value) : null;
        if (!(TOKEN_PATHS as readonly string[]).includes(token))
          fields.push({ path: `overrides.${key}.${token}`, code: "unknown_value", value: token });
        else if (!hex) fields.push({ path: `overrides.${key}.${token}`, code: "invalid" });
        else kept[token] = hex;
      }
      return kept;
    };
    const overrides = { dark: mode("dark"), light: mode("light") };

    if (fields.length) throw invalid(fields);
    return { name, seeds, overrides };
  }
}
