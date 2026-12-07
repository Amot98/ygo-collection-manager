import { ExternalLink, Eye, Minus, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CollectionRow_Serialize as CollectionRow } from "@/bindings";
import { useCard, useSettings, useUpdateCard } from "@/api/queries";
import { CardFacts, RarityName } from "@/components/domain/CardFacts";
import { CardPreview } from "@/components/domain/CardPreview";
import { ConditionChip, FirstEditionBadge, LanguageTag } from "@/components/domain/chips";
import { GalleryGrid, GalleryTile, TileAction } from "@/components/domain/GalleryTile";
import { useTypeLine, type GallerySize } from "@/components/domain/gallery";
import { Price, PriceTrend } from "@/components/domain/price";
import { Button } from "@/components/ui/button";
import { CONDITION_DOT, FRAME_COLOR, cardmarketUrl } from "@/domain/vocabulary";
import type { RowActions } from "@/features/collection/CollectionTable";
import { openExternal } from "@/lib/external";
import { cn } from "@/lib/cn";
import { useFormat } from "@/lib/format";

/** A row's unit price as shown: the market trend of its printing, the user's own otherwise. */
const unitPrice = (row: CollectionRow) => row.market?.trendCents ?? row.priceCents;

/** The collection's rows as tiles (docs/DESIGN.md › Galerie), and the whole card on demand. */
export function CollectionGallery({
  rows,
  size,
  selected,
  onSelect,
  actions,
}: {
  rows: CollectionRow[];
  size: GallerySize;
  selected: ReadonlySet<string>;
  onSelect: (row: CollectionRow, checked: boolean) => void;
  actions: RowActions;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const typeLine = useTypeLine();
  const update = useUpdateCard();
  const [previewed, setPreviewed] = useState<number | null>(null);
  const small = size === "S";

  const changeQuantity = (row: CollectionRow, delta: number) =>
    update.mutate({
      id: row.id,
      version: row.version,
      card: {
        passcode: row.passcode,
        name: row.name,
        language: row.language,
        quantity: row.quantity + delta,
        set: row.set,
        rarity: row.rarity,
        firstEdition: row.firstEdition,
        condition: row.condition,
        archetype: row.archetype,
        priceCents: row.priceCents,
        comment: row.comment,
      },
    });

  const preview = previewed != null ? rows[previewed] : undefined;

  return (
    <>
      <GalleryGrid size={size} label={t("nav.collection")}>
        {rows.map((row, index) => (
          <GalleryTile
            key={row.id}
            size={size}
            passcode={row.passcode}
            name={row.name}
            frame={row.kind?.frame ?? null}
            rarity={row.rarity}
            price={format.money(unitPrice(row))}
            quantity={row.quantity}
            quantityLabel={t("gallery.quantity", { count: row.quantity })}
            typeLine={typeLine(row.kind)}
            onPreview={() => setPreviewed(index)}
            onName={() => actions.open(row)}
            nameLabel={`${t("common.edit")} ${row.name}`}
            selection={{
              checked: selected.has(row.id),
              selecting: selected.size > 0,
              label: t("table.selectRow", { name: row.name }),
              onChange: (checked) => onSelect(row, checked),
            }}
            actions={
              <>
                {!small && (
                  <>
                    <TileAction
                      label={
                        row.quantity > 1 ? t("gallery.removeOne", { name: row.name }) : t("gallery.lastCopy")
                      }
                      disabled={row.quantity <= 1 || update.isPending}
                      onClick={() => changeQuantity(row, -1)}
                    >
                      <Minus aria-hidden className="size-4" />
                    </TileAction>
                    <span aria-hidden className="min-w-6 text-center text-caption font-semibold tabular-nums">
                      ×{row.quantity}
                    </span>
                    <TileAction
                      label={t("gallery.addOne", { name: row.name })}
                      disabled={update.isPending}
                      onClick={() => changeQuantity(row, 1)}
                    >
                      <Plus aria-hidden className="size-4" />
                    </TileAction>
                  </>
                )}
                <span className="ml-auto flex items-center gap-0.5">
                  <TileAction
                    label={t("gallery.preview", { name: row.name })}
                    onClick={() => setPreviewed(index)}
                  >
                    <Eye aria-hidden className="size-4" />
                  </TileAction>
                  <TileAction label={`${t("common.edit")} ${row.name}`} onClick={() => actions.open(row)}>
                    <Pencil aria-hidden className="size-4" />
                  </TileAction>
                  <TileAction
                    label={t("common.viewOnCardmarket", { name: row.name })}
                    onClick={() => openExternal(cardmarketUrl(row.name))}
                  >
                    <ExternalLink aria-hidden className="size-4" />
                  </TileAction>
                </span>
              </>
            }
            footer={
              small ? (
                <>
                  <span className="flex min-w-0 items-center gap-1.5 font-mono text-code text-fg-secondary">
                    {row.kind && (
                      <span
                        aria-hidden
                        className={cn("size-1.5 shrink-0 rounded-full", FRAME_COLOR[row.kind.frame])}
                      />
                    )}
                    <span className="truncate">{row.set}</span>
                    <span>{row.language}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-code font-semibold">
                    <span aria-hidden className={cn("size-1.5 rounded-full", CONDITION_DOT[row.condition])} />
                    {row.condition}
                  </span>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => actions.filterSet(row.set)}
                    aria-label={t("table.filterBy", { value: row.set })}
                    className="truncate font-mono text-code hover:underline"
                  >
                    {row.set}
                  </button>
                  <span className="inline-flex items-center gap-1">
                    <LanguageTag language={row.language} />
                    <ConditionChip condition={row.condition} />
                    {row.firstEdition && <FirstEditionBadge />}
                  </span>
                </>
              )
            }
          />
        ))}
      </GalleryGrid>
      <CardPreview
        index={previewed ?? 0}
        total={rows.length}
        onMove={setPreviewed}
        onClose={() => setPreviewed(null)}
        card={
          preview
            ? {
                passcode: preview.passcode,
                name: preview.name,
                frame: preview.kind?.frame ?? null,
                typeLine: typeLine(preview.kind),
                chips: (
                  <>
                    <span className="flex flex-wrap items-center gap-3">
                      <RarityName rarity={preview.rarity} />
                      <span className="font-mono text-code text-fg-secondary">{preview.set}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <LanguageTag language={preview.language} />
                      <ConditionChip condition={preview.condition} full />
                      {preview.firstEdition && <FirstEditionBadge />}
                      <span className="ml-1 text-caption text-fg-secondary tabular-nums">
                        {t("gallery.quantity", { count: preview.quantity })}
                      </span>
                    </span>
                  </>
                ),
                details: <PreviewFacts passcode={preview.passcode} />,
                price: (
                  <span className="flex items-baseline gap-2">
                    <Price cents={unitPrice(preview)} accent />
                    <span className="text-caption">
                      <PriceTrend
                        current={preview.market?.trendCents}
                        reference={preview.market?.avg30Cents}
                      />
                    </span>
                  </span>
                ),
                actions: (
                  <>
                    <Button
                      onClick={() => {
                        setPreviewed(null);
                        actions.open(preview);
                      }}
                    >
                      <Pencil aria-hidden className="size-4" />
                      {t("common.edit")}
                    </Button>
                    <Button variant="outlined" onClick={() => openExternal(cardmarketUrl(preview.name))}>
                      <ExternalLink aria-hidden className="size-4" />
                      {t("common.cardmarket")}
                    </Button>
                  </>
                ),
              }
            : null
        }
      />
    </>
  );
}

/** The card's attributes and text, read from the Database in the card language. */
function PreviewFacts({ passcode }: { passcode: number }) {
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const card = useCard(passcode, lang).data?.card;
  return card ? <CardFacts card={card} /> : null;
}
