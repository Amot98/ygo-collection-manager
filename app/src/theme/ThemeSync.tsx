import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { Settings_Serialize as Settings } from "@/bindings";

/**
 * Applies the core's preferences to the document: theme and mode as two attributes on <html>
 * (no React re-render — only colours change), interface language to i18next and `lang`.
 */
export function ThemeSync({ settings }: { settings: Settings }) {
  const { i18n } = useTranslation();

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.dataset.mode = settings.mode;
  }, [settings.theme, settings.mode]);

  useEffect(() => {
    document.documentElement.lang = settings.uiLanguage;
    if (i18n.language !== settings.uiLanguage) void i18n.changeLanguage(settings.uiLanguage);
  }, [settings.uiLanguage, i18n]);

  return null;
}
