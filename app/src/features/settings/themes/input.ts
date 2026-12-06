/** What the theme forms accept, shared by the editor and the rename dialog. */

/** What a hex field shows while typing: capitals, `#` added in front. */
export function hexInput(value: string): string {
  const text = value.trim().toUpperCase();
  if (!text) return "";
  return text.startsWith("#") ? text : `#${text}`;
}

export type ThemeNameError = "nameRequired" | "nameTaken";

/** What is wrong with a theme name: empty, or already taken (by another theme, or as the core
 * last answered). The core checks again on save. */
export function themeNameError(
  name: string,
  taken: Set<string>,
  serverTaken: string | null = null,
): ThemeNameError | null {
  const trimmed = name.trim();
  if (!trimmed) return "nameRequired";
  const folded = trimmed.toLowerCase();
  if (taken.has(folded) || serverTaken?.toLowerCase() === folded) return "nameTaken";
  return null;
}
