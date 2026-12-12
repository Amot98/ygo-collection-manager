/**
 * What a part of the assistant's reading filters on, in the interface's words: a label (the
 * dimension, as the filters name it) and a value (« Lumière », « ≥ 2 500 », « 5,01 € – … »).
 */
import type { TFunction } from "i18next";
import type { Bounds_Serialize as Bounds, ReadFilter_Serialize as ReadFilter } from "@/bindings";
import { MONSTER_FRAMES } from "@/domain/vocabulary";
import type { Format } from "@/lib/format";

/** `8`, `≥ 2 500`, `≤ 1 000`, `4 – 6`. */
export function bounds(b: Bounds, show: (value: number) => string): string {
  if (b.min != null && b.max != null)
    return b.min === b.max ? show(b.min) : `${show(b.min)} – ${show(b.max)}`;
  if (b.min != null) return `≥ ${show(b.min)}`;
  if (b.max != null) return `≤ ${show(b.max)}`;
  return "";
}

export function describe(filter: ReadFilter, t: TFunction, format: Format): { label: string; value: string } {
  const list = (prefix: string, values: readonly (string | number)[]) =>
    values.map((v) => t(`${prefix}.${v}`)).join(", ");
  const number = (v: number) => format.number(v);
  switch (filter.kind) {
    case "frame":
      return {
        label: t("filters.frame"),
        value: MONSTER_FRAMES.every((f) => filter.value.includes(f))
          ? t("assistant.allMonsters")
          : list("frames", filter.value),
      };
    case "pendulum":
      return { label: t("filters.frame"), value: t("frames.PENDULUM") };
    case "attribute":
      return { label: t("filters.attribute"), value: list("attributes", filter.value) };
    case "cardType":
      return { label: t("filters.type"), value: list("types", filter.value) };
    case "subtype":
      return { label: t("filters.ability"), value: list("subtypes", filter.value) };
    case "level":
      return { label: t("assistant.level"), value: bounds(filter.value, number) };
    case "rank":
      return { label: t("assistant.rank"), value: bounds(filter.value, number) };
    case "linkRating":
      return { label: t("assistant.linkRating"), value: bounds(filter.value, number) };
    case "atk":
      return { label: t("filters.atk"), value: bounds(filter.value, number) };
    case "def":
      return { label: t("filters.def"), value: bounds(filter.value, number) };
    case "limit":
      return { label: t("filters.banlist"), value: list("limits", filter.value) };
    case "ownership":
      return {
        label: t("filters.ownership"),
        value: t(filter.value === "missing" ? "filters.ownershipMissing" : "filters.ownershipOwned"),
      };
    case "language":
      return { label: t("filters.language"), value: list("languages", filter.value) };
    case "condition":
      return { label: t("filters.condition"), value: list("conditions", filter.value) };
    case "rarity":
      return { label: t("filters.rarity"), value: list("rarities", filter.value) };
    case "edition":
      return {
        label: t("filters.edition"),
        value: t(filter.value === "FIRST" ? "assistant.firstEdition" : "assistant.unlimitedEdition"),
      };
    case "price":
      return { label: t("filters.price"), value: bounds(filter.value, format.money) };
    case "market":
      return { label: t("assistant.market"), value: bounds(filter.value, format.money) };
    case "quantity":
      return { label: t("filters.quantity"), value: bounds(filter.value, number) };
    case "set":
      return { label: t("filters.set"), value: filter.value.join(", ") };
  }
}
