import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "@/i18n/en";
import fr from "@/i18n/fr";

export const resources = { fr: { translation: fr }, en: { translation: en } } as const;

/** The language comes from the core's settings (see ThemeSync), not from the browser. */
void i18n.use(initReactI18next).init({
  resources,
  lng: "fr",
  fallbackLng: "fr",
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
