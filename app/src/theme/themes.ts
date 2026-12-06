import type { ThemeId } from "@/bindings";

/**
 * The theme registry: adding a theme is a palette in src/theme/tokens.json plus one line here
 * (and its label in both languages).
 */
export const THEMES: readonly { id: ThemeId; labelKey: `themes.${ThemeId}` }[] = [
  { id: "darkMagician", labelKey: "themes.darkMagician" },
  { id: "blueEyes", labelKey: "themes.blueEyes" },
];

/** The four shades a theme card previews. */
export const THEME_SWATCHES = ["bg-background", "bg-primary", "bg-secondary", "bg-accent"] as const;
