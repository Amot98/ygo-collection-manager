import type { Attribute, Language } from "@/bindings";
import dark from "@/assets/attributes/dark.svg";
import divine from "@/assets/attributes/divine.svg";
import earth from "@/assets/attributes/earth.svg";
import fire from "@/assets/attributes/fire.svg";
import light from "@/assets/attributes/light.svg";
import water from "@/assets/attributes/water.svg";
import wind from "@/assets/attributes/wind.svg";
import de from "@/assets/flags/de.svg";
import es from "@/assets/flags/es.svg";
import fr from "@/assets/flags/fr.svg";
import gb from "@/assets/flags/gb.svg";
import it from "@/assets/flags/it.svg";
import pt from "@/assets/flags/pt.svg";

/** Bundled pictures: the application is offline and loads nothing from the network. */
export const ATTRIBUTE_ICON: Record<Attribute, string> = {
  DARK: dark,
  DIVINE: divine,
  EARTH: earth,
  FIRE: fire,
  LIGHT: light,
  WATER: water,
  WIND: wind,
};

export const FLAG: Record<Language, string> = { FR: fr, EN: gb, DE: de, IT: it, ES: es, PT: pt };
