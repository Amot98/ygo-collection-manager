import { useTranslation } from "react-i18next";
import type { Card_Serialize as Card, CollectionRarity, DatabaseRarity } from "@/bindings";
import { AttributeIcon, BanlistIndicator, LevelIndicator, RarityBadge } from "@/components/domain/chips";
import { statValue } from "@/domain/vocabulary";

/**
 * What a card is, for the whole-card preview: attribute, level, ATK / DEF and banlist on one
 * line, then its text (scrolling when long).
 */
export function CardFacts({ card }: { card: Card }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 text-caption text-fg-secondary">
        {card.attribute && <AttributeIcon attribute={card.attribute} />}
        <LevelIndicator frame={card.frame} level={card.level} />
        {card.atk != null && (
          <span className="font-mono text-code font-semibold text-fg tabular-nums">
            {t("card.atk")} {statValue(card.atk)}
            {card.frame !== "LINK" && ` / ${t("card.def")} ${statValue(card.def)}`}
          </span>
        )}
        <BanlistIndicator limit={card.limit} />
      </div>
      {card.pendulumText && (
        <p className="text-body whitespace-pre-line text-fg-secondary">{card.pendulumText}</p>
      )}
      {card.description && (
        <p className="relative max-h-72 overflow-y-auto text-body whitespace-pre-line text-fg-secondary">
          {card.description}
        </p>
      )}
    </div>
  );
}

/** A rarity as its badge and its name written out. */
export function RarityName({ rarity }: { rarity: CollectionRarity | DatabaseRarity }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-2">
      <RarityBadge rarity={rarity} />
      <span className="text-body-strong">{t(`rarities.${rarity}`)}</span>
    </span>
  );
}
