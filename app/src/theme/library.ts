import type { ThemeLibrary_Serialize as ThemeLibrary } from "@/bindings";

/** The themes the core ships, in list order (`themes::BUILTIN_THEMES`). */
export const BUILTIN_THEMES = ["darkMagician", "blueEyes"] as const;
export type BuiltinThemeId = (typeof BUILTIN_THEMES)[number];

export const isBuiltinTheme = (id: string): id is BuiltinThemeId =>
  (BUILTIN_THEMES as readonly string[]).includes(id);

/** The ids of the themes that can be shown, in list order, as the core orders them: built-in
 * ones not removed, then the user's own. Without a library (not read yet, or unreadable), the
 * built-in ones. */
export function availableThemes(library: ThemeLibrary | undefined): string[] {
  const removed = library?.removedBuiltins ?? [];
  return [
    ...BUILTIN_THEMES.filter((id) => !removed.includes(id)),
    ...(library?.themes ?? []).filter((t) => !isBuiltinTheme(t.id)).map((t) => t.id),
  ];
}
