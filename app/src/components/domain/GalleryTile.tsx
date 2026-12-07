import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CollectionRarity, DatabaseRarity, Frame } from "@/bindings";
import type { GallerySize } from "@/components/domain/gallery";
import { CardArt } from "@/components/domain/CardArt";
import { RarityBadge } from "@/components/domain/chips";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { FRAME_COLOR } from "@/domain/vocabulary";
import { cn } from "@/lib/cn";

/**
 * The gallery tile shared by the collection and the Database (docs/DESIGN.md › Galerie):
 *
 * 1. the illustration, 4:3 framed high (square in size S), which opens the whole card;
 * 2. a 3 px edge in the colour of the card's frame;
 * 3. on frosted pills over the artwork: the rarity top right, the price in gold bottom left, the
 *    quantity bottom right; on hover or focus a bar of actions replaces price and quantity;
 * 4. the name on two lines, the type in small capitals, then a footer in a constant order;
 * 5. a pile of one or two cards behind the tile when it stands for more than one copy.
 *
 * Selection is optional: its box shows on hover or focus, and on every tile once `selecting`.
 */

const GRID: Record<GallerySize, string> = {
  S: "grid-cols-gallery-s gap-3",
  M: "grid-cols-gallery-m gap-4",
  L: "grid-cols-gallery-l gap-5",
};

/** The grid the tiles sit in; `label` names the list for screen readers. */
export function GalleryGrid({
  size,
  label,
  children,
}: {
  size: GallerySize;
  label: string;
  children: ReactNode;
}) {
  return (
    <ul aria-label={label} className={cn("grid", GRID[size])}>
      {children}
    </ul>
  );
}

const glass =
  "inline-flex h-6 items-center rounded-full border border-border bg-surface-elevated/80 px-2 text-caption font-semibold tabular-nums backdrop-blur-sm";

export function GalleryTile({
  size,
  passcode,
  name,
  frame,
  rarity,
  moreRarities = 0,
  price,
  quantity,
  quantityLabel,
  quantityPill = true,
  typeLine,
  footer,
  actions,
  onPreview,
  onName,
  nameLabel,
  selection,
}: {
  size: GallerySize;
  passcode: number;
  name: string;
  frame: Frame | null;
  rarity: CollectionRarity | DatabaseRarity | null;
  /** Other rarities of the same printing, beside the one shown. */
  moreRarities?: number;
  /** The price pill's text (already formatted), `null` for none. */
  price: string | null;
  /** Copies this tile stands for: a pill when above 0, a pile when above 1. */
  quantity: number;
  quantityLabel: string;
  /** Whether the quantity has its pill (the Database says it in the footer instead). */
  quantityPill?: boolean;
  typeLine: string | null;
  footer: ReactNode;
  /** The hover bar's buttons. */
  actions: ReactNode;
  onPreview: () => void;
  /** What clicking the name does (the edit form, the add form). */
  onName?: () => void;
  nameLabel?: string;
  selection?: {
    checked: boolean;
    /** Some tile is selected: every box shows. */
    selecting: boolean;
    label: string;
    onChange: (checked: boolean) => void;
  };
}) {
  const { t } = useTranslation();
  const small = size === "S";
  const pile = Math.min(Math.max(quantity - 1, 0), 2);
  const selected = selection?.checked === true;
  const reveal =
    "invisible opacity-0 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100";
  return (
    <li className="pr-2 pb-2">
      <article className="gallery-tile group relative isolate h-full">
        {pile >= 2 && (
          <span
            aria-hidden
            className="absolute inset-0 -z-10 translate-2 rounded-md border border-border bg-surface"
          />
        )}
        {pile >= 1 && (
          <span
            aria-hidden
            className="absolute inset-0 -z-10 translate-1 rounded-md border border-border bg-paper"
          />
        )}
        <div
          className={cn(
            "relative flex h-full flex-col overflow-hidden rounded-md border bg-paper transition-[transform,box-shadow] duration-200 group-hover:-translate-y-0.5 group-hover:shadow-e2",
            selected
              ? "border-primary ring-2 ring-primary"
              : "border-border group-hover:border-border-active",
          )}
        >
          <div className="relative">
            <button
              type="button"
              onClick={onPreview}
              aria-label={t("gallery.preview", { name })}
              className="block w-full"
            >
              <CardArt passcode={passcode} name={name} frame={frame} shape={small ? "square" : "wide"} />
            </button>
            {selection && (
              <span
                className={cn(
                  "absolute top-2 left-2 inline-flex rounded-sm bg-surface-elevated/80 p-1 backdrop-blur-sm",
                  !selection.selecting && !selected && reveal,
                )}
              >
                <Checkbox
                  aria-label={selection.label}
                  checked={selection.checked}
                  onCheckedChange={(checked) => selection.onChange(checked === true)}
                />
              </span>
            )}
            {rarity && (
              <span className="absolute top-2 right-2 flex items-center gap-1">
                {moreRarities > 0 && (
                  <span className={glass} title={t("gallery.moreRarities", { count: moreRarities })}>
                    +{moreRarities}
                  </span>
                )}
                {/* An opaque backing: the badge stays readable over any artwork. */}
                <span className="rounded-sm bg-paper shadow-e2">
                  <RarityBadge rarity={rarity} />
                </span>
              </span>
            )}
            <span
              className={cn(
                "pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 transition-opacity group-focus-within:opacity-0 group-hover:opacity-0",
              )}
            >
              {price ? <span className={cn(glass, "text-accent-text")}>{price}</span> : <span />}
              {quantityPill && quantity > 0 && (
                <span className={glass}>
                  <span aria-hidden>×{quantity}</span>
                  <span className="sr-only">{quantityLabel}</span>
                </span>
              )}
            </span>
            <div
              role="group"
              aria-label={t("gallery.actions", { name })}
              className={cn(
                "absolute inset-x-2 bottom-2 flex items-center gap-0.5 rounded-md border border-border bg-surface-elevated/90 p-0.5 backdrop-blur-sm transition-opacity",
                reveal,
              )}
            >
              {actions}
            </div>
          </div>
          <span aria-hidden className={cn("h-0.75 shrink-0", frame ? FRAME_COLOR[frame] : "bg-border")} />
          <div className={cn("flex flex-1 flex-col", small ? "gap-1 px-2.5 py-2" : "gap-2 p-3")}>
            <h3
              className={cn(small ? "truncate text-body-strong" : "line-clamp-2 text-body-strong")}
              title={name}
            >
              {onName ? (
                <button
                  type="button"
                  onClick={onName}
                  aria-label={nameLabel}
                  className="text-left hover:underline"
                >
                  {name}
                </button>
              ) : (
                name
              )}
            </h3>
            {!small && (
              <p className="flex min-h-8 items-start gap-1.5 text-overline text-fg-secondary uppercase">
                {frame && (
                  <span
                    aria-hidden
                    className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", FRAME_COLOR[frame])}
                  />
                )}
                <span className="line-clamp-2">{typeLine}</span>
              </p>
            )}
            <div
              className={cn(
                "mt-auto flex items-center justify-between gap-2",
                !small && "border-t border-border pt-2",
              )}
            >
              {footer}
            </div>
          </div>
        </div>
      </article>
    </li>
  );
}

/** One of the hover bar's buttons: an icon, its label as tooltip and accessible name. */
export function TileAction({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex size-7 items-center justify-center rounded-sm text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/** Tiles standing in while the first page loads. */
export function GallerySkeleton({ size }: { size: GallerySize }) {
  return (
    <ul aria-busy className={cn("grid", GRID[size])}>
      {Array.from({ length: size === "S" ? 12 : 8 }, (_, i) => (
        <li key={i} className="pr-2 pb-2">
          <div className="flex flex-col overflow-hidden rounded-md border border-border bg-paper">
            <Skeleton className={cn("rounded-none", size === "S" ? "aspect-square" : "aspect-4/3")} />
            <div className="flex flex-col gap-2 p-3">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-3 w-3/5" />
              <div className="flex justify-between pt-2">
                <Skeleton className="h-5 w-12" />
                <Skeleton className="h-5 w-20" />
              </div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** « Taille S M L », in the toolbar beside the view switch. */
export function GallerySizeToggle({
  value,
  onChange,
}: {
  value: GallerySize;
  onChange: (size: GallerySize) => void;
}) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="text-caption text-fg-secondary">
        {t("gallery.size")}
      </span>
      <SegmentedGroup<GallerySize>
        label={t("gallery.size")}
        value={value}
        onValueChange={onChange}
        options={(["S", "M", "L"] as const).map((s) => ({
          value: s,
          label: (
            <>
              <span aria-hidden>{s}</span>
              <span className="sr-only">{t(`gallery.sizes.${s}`)}</span>
            </>
          ),
        }))}
      />
    </span>
  );
}
