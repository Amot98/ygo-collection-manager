import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Settings_Serialize as Settings, ThemeMode } from "@/bindings";
import { notifyInfo } from "@/api/notify";
import { useThemeLibrary, useUpdateSettings } from "@/api/queries";
import { paletteRule } from "@/theme/derive";
import { availableThemes, DEFAULT_THEME, paletteOf, themeEntries } from "@/theme/themes";

const STYLE_ID = "ygo-custom-themes";
const MODES: ThemeMode[] = ["dark", "light"];

/**
 * Applies the core's preferences to the document: theme and mode as two attributes on <html>
 * (no React re-render — only colours change), interface language to i18next and `lang`.
 *
 * Stored themes (the user's, and built-in ones they edited) get the same kind of rules as
 * tokens.css gives the built-in ones, derived from their seeds into one <style> element, so
 * `data-theme="<id>"` works anywhere (the theme cards' swatches use it too). The repeated
 * attribute makes an edited built-in theme's rule win over tokens.css. An active theme that no
 * longer exists falls back on the first one left.
 */
export function ThemeSync({ settings }: { settings: Settings }) {
  const { t, i18n } = useTranslation();
  const library = useThemeLibrary();
  const update = useUpdateSettings();
  const available = availableThemes(library.data);
  const known = available.includes(settings.theme);
  const fallback = available[0] ?? DEFAULT_THEME;
  const theme = known ? settings.theme : fallback;

  useEffect(() => {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      document.head.append(style);
    }
    style.textContent = themeEntries(library.data, () => "")
      .filter((entry) => entry.theme)
      .flatMap((entry) =>
        MODES.map((mode) =>
          paletteRule(
            `[data-theme="${entry.id}"][data-theme][data-mode="${mode}"]`,
            paletteOf(entry, mode),
            mode,
          ),
        ),
      )
      .join("\n\n");
  }, [library.data]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.mode = settings.mode;
  }, [theme, settings.mode]);

  // Said once: the preference is moved to the theme shown, so the next start is quiet.
  const announced = useRef(false);
  const { mutate } = update;
  const fallbackName = themeEntries(library.data, (id) => t(`themes.${id}`)).find(
    (e) => e.id === fallback,
  )?.name;
  useEffect(() => {
    if (known || !library.isSuccess || library.isFetching || announced.current) return;
    announced.current = true;
    mutate({ theme: fallback });
    notifyInfo(t("themes.missing", { name: fallbackName ?? fallback }));
  }, [known, library.isSuccess, library.isFetching, mutate, t, fallback, fallbackName]);

  useEffect(() => {
    document.documentElement.lang = settings.uiLanguage;
    if (i18n.language !== settings.uiLanguage) void i18n.changeLanguage(settings.uiLanguage);
  }, [settings.uiLanguage, i18n]);

  return null;
}
