/**
 * The collection's vocabulary as small chips. Information is never carried by colour
 * alone: each chip has a code or a label, and the full name as a tooltip / accessible name.
 */
import { Check, Minus, Star } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Attribute, CatalogueRarity, CollectionRarity, Condition, Frame, Language } from "@/bindings";
import { Tooltip } from "@/components/ui/tooltip";
import { ATTRIBUTE_ICON, FLAG } from "@/components/domain/assets";
import { CONDITION_DOT, CONDITION_TINT, FRAME_COLOR, RARITY_CODE, rarityTier } from "@/domain/vocabulary";
import { cn } from "@/lib/cn";

const chip =
  "inline-flex h-6 items-center gap-1.5 rounded-sm border px-1.5 text-caption font-semibold whitespace-nowrap";

export function ConditionChip({ condition, full = false }: { condition: Condition; full?: boolean }) {
  const { t } = useTranslation();
  const label = t(`conditions.${condition}`);
  return (
    <Tooltip label={label}>
      <span
        className={cn(chip, "text-fg", CONDITION_TINT[condition])}
        aria-label={full ? undefined : `${condition} · ${label}`}
      >
        <span aria-hidden className={cn("size-2 rounded-full", CONDITION_DOT[condition])} />
        {condition}
        {full && <span className="font-normal">· {label}</span>}
      </span>
    </Tooltip>
  );
}

const TIER = [
  "border-border text-fg-secondary",
  "border-rarity-silver/55 bg-rarity-silver/10 text-fg",
  "border-rarity-blue/55 bg-rarity-blue/12 text-fg",
  "border-accent/65 bg-accent/12 text-accent-text",
  "border-transparent bg-surface text-fg",
] as const;

export function RarityBadge({ rarity }: { rarity: CollectionRarity | CatalogueRarity }) {
  const { t } = useTranslation();
  const tier = rarityTier(rarity);
  const label = t(`rarities.${rarity}`);
  const badge = (
    <span className={cn(chip, "font-mono", TIER[tier])} aria-label={label}>
      {RARITY_CODE[rarity]}
    </span>
  );
  return (
    <Tooltip label={label}>
      {/* Foil: a one-pixel gradient border, drawn by a padded gradient wrapper. */}
      {tier === 4 ? <span className="inline-flex rounded-sm bg-rarity-foil p-px">{badge}</span> : badge}
    </Tooltip>
  );
}

/** A language's flag, decorative: the code or name beside it is what is read. */
export function Flag({ language }: { language: Language }) {
  return <img src={FLAG[language]} alt="" className="h-2.75 w-4 shrink-0 rounded-xs" />;
}

export function LanguageTag({ language }: { language: Language }) {
  const { t } = useTranslation();
  return (
    <Tooltip label={t(`languages.${language}`)}>
      <span className={cn(chip, "border-border text-fg")} aria-label={t(`languages.${language}`)}>
        <Flag language={language} />
        <span className="font-mono">{language}</span>
      </span>
    </Tooltip>
  );
}

export function FirstEditionBadge() {
  const { t } = useTranslation();
  return (
    <span className={cn(chip, "border-fg bg-fg text-background")} title={t("card.firstEditionLong")}>
      {t("card.firstEdition")}
    </span>
  );
}

/** Order everywhere: rarity · language · condition · 1st edition. */
export function PrintingDetails({
  rarity,
  language,
  condition,
  firstEdition,
}: {
  rarity: CollectionRarity;
  language: Language;
  condition: Condition;
  firstEdition: boolean;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <RarityBadge rarity={rarity} />
      <LanguageTag language={language} />
      <ConditionChip condition={condition} />
      {firstEdition && <FirstEditionBadge />}
    </span>
  );
}

export function FrameChip({ frame }: { frame: Frame }) {
  const { t } = useTranslation();
  return (
    <span className={cn(chip, "border-border text-fg")}>
      <span aria-hidden className={cn("h-3 w-2 rounded-xs", FRAME_COLOR[frame])} />
      {t(`frames.${frame}`)}
    </span>
  );
}

export function AttributeIcon({
  attribute,
  withLabel = true,
}: {
  attribute: Attribute;
  withLabel?: boolean;
}) {
  const { t } = useTranslation();
  const label = t(`attributes.${attribute}`);
  const icon = <img src={ATTRIBUTE_ICON[attribute]} alt={withLabel ? "" : label} className="size-4" />;
  return withLabel ? (
    <span className="inline-flex items-center gap-1.5 text-caption font-semibold tracking-wide uppercase">
      {icon}
      {label}
    </span>
  ) : (
    <Tooltip label={label}>{icon}</Tooltip>
  );
}

export function LevelIndicator({ frame, level }: { frame: Frame; level: number | null }) {
  const { t } = useTranslation();
  if (level == null) return null;
  // There is no LINK-0: a catalogue imported before 1.0.1 stored 0 for some Link monsters.
  if (frame === "LINK")
    return level < 1 ? null : <span className="font-mono text-code">{t("card.link", { n: level })}</span>;
  return (
    <span className="inline-flex items-center gap-1 text-caption font-semibold">
      <Star aria-hidden className={cn("size-3.5", frame === "XYZ" ? "text-fg" : "fill-accent text-accent")} />
      {t(frame === "XYZ" ? "card.rank" : "card.level", { n: level })}
    </span>
  );
}

const BANLIST_TONE = [
  "border-error text-error",
  "border-warning text-warning",
  "border-info text-info",
] as const;

export function BanlistIndicator({ limit }: { limit: number }) {
  const { t } = useTranslation();
  if (limit >= 3) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-caption font-semibold">
      <span
        aria-hidden
        className={cn(
          "inline-flex size-4 items-center justify-center rounded-full border text-overline",
          BANLIST_TONE[limit],
        )}
      >
        {limit}
      </span>
      {t(`limits.${limit}`)}
    </span>
  );
}

export function OwnershipBadge({ owned }: { owned: number }) {
  const { t } = useTranslation();
  return owned > 0 ? (
    <span className={cn(chip, "rounded-full border-success/45 bg-success/12 px-2 text-success")}>
      <Check aria-hidden className="size-3.5" />
      {t("card.owned", { count: owned })}
    </span>
  ) : (
    <span className={cn(chip, "rounded-full border-dashed border-border px-2 text-fg-secondary")}>
      <Minus aria-hidden className="size-3.5" />
      {t("card.missing")}
    </span>
  );
}
