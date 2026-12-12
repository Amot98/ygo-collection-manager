import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { usePriceMoves, useSettings } from "@/api/queries";
import { RarityBadge } from "@/components/domain/chips";
import { PriceTrend } from "@/components/domain/price";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useUiState } from "@/components/layout/UiState";
import { exactNameQuery } from "@/lib/exactName";
import { useFormat } from "@/lib/format";

/**
 * « Variations de prix »: the collection's printings whose trend moved by at least the alert
 * threshold between the two latest price updates, largest move first, each leading to its copies.
 * Opened from the toast a price update raises, and from Paramètres › Données.
 */
export function PriceMovesDialog() {
  const { priceMovesOpen, setPriceMovesOpen } = useUiState();
  return (
    <Dialog open={priceMovesOpen} onOpenChange={setPriceMovesOpen}>
      {priceMovesOpen && <PriceMovesContent />}
    </Dialog>
  );
}

function PriceMovesContent() {
  const { t } = useTranslation();
  const { setPriceMovesOpen } = useUiState();
  const format = useFormat();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const query = usePriceMoves(lang);
  const data = query.data;
  const description = !data
    ? undefined
    : data.previousAt && data.latestAt
      ? t("priceMoves.description", {
          percent: data.percent,
          from: format.date(data.previousAt),
          to: format.date(data.latestAt),
        })
      : t("priceMoves.needsTwo");
  return (
    <DialogContent width="lg" title={t("priceMoves.title")} description={description}>
      {query.isError ? (
        <p role="alert" className="pb-1 text-body text-error">
          {t("priceMoves.failed")}
        </p>
      ) : !data ? (
        <p className="pb-1 text-body text-fg-secondary">{t("states.loading")}</p>
      ) : data.moves.length === 0 ? (
        data.latestAt && (
          <p className="pb-1 text-body text-fg-secondary">
            {t("priceMoves.none", { percent: data.percent })}
          </p>
        )
      ) : (
        <table className="mb-1 w-full text-body">
          <thead className="text-left text-caption text-fg-secondary">
            <tr>
              <th className="py-1 font-semibold">{t("priceMoves.card")}</th>
              <th className="py-1 font-semibold">{t("priceMoves.printing")}</th>
              <th className="py-1 text-right font-semibold">{t("priceMoves.copies")}</th>
              <th className="py-1 text-right font-semibold">{t("priceMoves.before")}</th>
              <th className="py-1 text-right font-semibold">{t("priceMoves.now")}</th>
              <th className="py-1 text-right font-semibold">{t("priceMoves.change")}</th>
            </tr>
          </thead>
          <tbody>
            {data.moves.map((move) => (
              <tr key={`${move.passcode}|${move.setCode}|${move.rarity}`} className="border-t border-border">
                <td className="py-1.5">
                  {/* The collection, searched for this card's name as a phrase. */}
                  <Link
                    to="/collection"
                    search={{ q: exactNameQuery(move.name) }}
                    aria-label={t("priceMoves.showCopies", { name: move.name })}
                    className="text-body-strong text-primary-text hover:underline"
                    onClick={() => setPriceMovesOpen(false)}
                  >
                    {move.name}
                  </Link>
                </td>
                <td className="py-1.5">
                  <span className="inline-flex items-center gap-2">
                    <span className="font-mono text-code">{move.setCode}</span>
                    <RarityBadge rarity={move.rarity} />
                  </span>
                </td>
                <td className="py-1.5 text-right tabular-nums">{format.number(move.quantity)}</td>
                <td className="py-1.5 text-right text-fg-secondary tabular-nums">
                  {format.money(move.previousCents)}
                </td>
                <td className="py-1.5 text-right text-accent-text tabular-nums">
                  {format.money(move.currentCents)}
                </td>
                <td className="py-1.5 text-right">
                  <PriceTrend current={move.currentCents} reference={move.previousCents} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </DialogContent>
  );
}
