import { Link, useNavigate } from "@tanstack/react-router";
import { CircleCheck, LayoutGrid, MoreHorizontal, Plus, TriangleAlert, Upload } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { DeckSummary_Serialize as DeckSummary } from "@/bindings";
import { notifyError } from "@/api/notify";
import { useDecks } from "@/api/queries";
import { CardThumb } from "@/components/domain/CardThumb";
import { EmptyState } from "@/components/feedback/EmptyState";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Skeleton } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { DeleteDeckDialog, RenameDeckDialog } from "@/features/decks/DeckDialogs";
import { issueSummary } from "@/features/decks/messages";
import { useDeckSession } from "@/features/decks/session";
import { useDeckActions } from "@/features/decks/useDeckActions";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

type SortKey = "recent" | "name" | "value";

function sorted(decks: DeckSummary[], key: SortKey): DeckSummary[] {
  const list = [...decks];
  if (key === "name") return list.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  if (key === "value")
    return list.sort((a, b) => (b.valueCents ?? -1) - (a.valueCents ?? -1) || a.name.localeCompare(b.name));
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

/** Mes decks: every deck as a card (fan, state, sizes, ownership, value, Genesys points). */
export function DecksHome() {
  const { t } = useTranslation();
  const decks = useDecks();
  const { setImportOpen } = useDeckSession();
  const [sort, setSort] = useState<SortKey>("recent");

  const actions = (
    <>
      <Button variant="outlined" onClick={() => setImportOpen(true)}>
        <Upload aria-hidden className="size-4" />
        {t("decks.importDeck")}
      </Button>
      <Link
        to="/decks/nouveau"
        className="inline-flex h-control-md items-center gap-2 rounded-md bg-primary px-4 text-body-strong text-primary-fg hover:bg-primary/90"
      >
        <Plus aria-hidden className="size-4" />
        {t("decks.newDeck")}
      </Link>
    </>
  );

  if (decks.data?.length === 0) {
    return (
      <EmptyState icon={LayoutGrid} title={t("decks.empty.title")} actions={actions}>
        <p>{t("decks.empty.body")}</p>
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 font-display text-h1">{t("decks.title")}</h1>
        <span className="flex items-center gap-2 text-caption text-fg-secondary">
          {t("decks.sortLabel")}
          <Select
            value={sort}
            onValueChange={setSort}
            label={t("decks.sortLabel")}
            className="h-control-sm w-48"
            options={(["recent", "name", "value"] as const).map((value) => ({
              value,
              label: t(`decks.sort.${value}`),
            }))}
          />
        </span>
        {actions}
      </div>
      {decks.isError && <p className="text-body text-error">{t("decks.loadError")}</p>}
      <div className="grid grid-cols-decks gap-4">
        {decks.isPending &&
          Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-48 rounded-md" />)}
        {decks.data && sorted(decks.data, sort).map((deck) => <DeckCard key={deck.id} deck={deck} />)}
      </div>
    </div>
  );
}

function DeckCard({ deck }: { deck: DeckSummary }) {
  const { t } = useTranslation();
  const format = useFormat();
  const navigate = useNavigate();
  const { setExportTarget } = useDeckSession();
  const actions = useDeckActions();
  const [deleting, setDeleting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const problem = deck.issues[0];
  const open = () => void navigate({ to: "/decks/$deckId", params: { deckId: deck.id } });

  return (
    <article className="flex flex-col gap-3 rounded-md border border-border bg-paper p-4">
      <div className="flex items-start gap-3">
        <Fan deck={deck} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Link
            to="/decks/$deckId"
            params={{ deckId: deck.id }}
            className="truncate font-display text-h3 font-semibold hover:text-primary-text hover:underline"
          >
            {deck.name}
          </Link>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 text-caption",
              problem ? "text-warning" : "text-success",
            )}
          >
            {problem ? (
              <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
            ) : (
              <CircleCheck aria-hidden className="size-3.5 shrink-0" />
            )}
            {problem
              ? issueSummary(t, problem)
              : t("decks.validSince", { when: format.relative(deck.updatedAt) })}
          </span>
          <span
            className="truncate font-mono text-caption whitespace-nowrap text-fg-secondary tabular-nums"
            title={t("decks.mainCountTitle", { ...deck.counts })}
          >
            {t("decks.mainCount", { count: deck.counts.main })}
          </span>
        </div>
        <Menu>
          <MenuTrigger
            aria-label={t("decks.actions", { name: deck.name })}
            className="inline-flex size-control-sm items-center justify-center rounded-md text-fg-secondary hover:bg-surface-hover hover:text-fg"
          >
            <MoreHorizontal aria-hidden className="size-5" />
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={open}>{t("decks.open")}</MenuItem>
            <MenuItem onSelect={() => setRenaming(true)}>{t("decks.rename")}</MenuItem>
            <MenuItem onSelect={() => void actions.duplicate(deck.id, deck.name).catch(() => undefined)}>
              {t("decks.duplicate")}
            </MenuItem>
            <MenuItem onSelect={() => setExportTarget({ id: deck.id })}>{t("decks.export")}</MenuItem>
            <MenuItem tone="danger" onSelect={() => setDeleting(true)}>
              {t("decks.delete")}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      <dl className="grid grid-cols-3 gap-2 border-t border-border pt-3">
        <div className="flex flex-col">
          <dt className="text-caption text-fg-secondary">{t("decks.ownership")}</dt>
          <dd className="text-body-strong tabular-nums">
            {deck.owned.owned}/{deck.owned.total}
          </dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-caption text-fg-secondary">{t("decks.value")}</dt>
          <dd className="text-body-strong text-accent-text tabular-nums">{format.money(deck.valueCents)}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-caption text-fg-secondary">{t("decks.genesys")}</dt>
          <dd className="text-body-strong tabular-nums">
            {deck.genesysPoints == null
              ? t("common.none")
              : deck.genesysForbidden > 0
                ? t("decks.forbiddenInGenesys", { count: deck.genesysForbidden })
                : t("decks.points", { points: format.number(deck.genesysPoints) })}
          </dd>
        </div>
      </dl>
      <DeleteDeckDialog
        name={deck.name}
        open={deleting}
        onOpenChange={setDeleting}
        pending={actions.pending}
        onConfirm={() =>
          void actions
            .remove(deck.id)
            .then(() => setDeleting(false))
            .catch(() => undefined)
        }
      />
      <RenameDeckDialog
        name={deck.name}
        open={renaming}
        onOpenChange={setRenaming}
        pending={actions.pending}
        onRename={(name) =>
          void actions
            .rename(deck.id, name)
            .then(() => setRenaming(false))
            .catch(notifyError)
        }
      />
    </article>
  );
}

/** Two cards fanned: the first of the Main Deck in front, the first of the Extra behind. */
function Fan({ deck }: { deck: DeckSummary }) {
  const { t } = useTranslation();
  return (
    <div
      role="img"
      aria-label={t("decks.cover", { name: deck.name })}
      className="relative h-27.5 w-21 shrink-0"
    >
      {deck.secondPasscode != null && (
        <span className="absolute top-0 left-3.5 rotate-fan-back">
          <CardThumb passcode={deck.secondPasscode} name={deck.name} frame={null} size="fan" />
        </span>
      )}
      {deck.coverPasscode != null ? (
        <span className="absolute top-3.5 left-0 rotate-fan-front">
          <CardThumb passcode={deck.coverPasscode} name={deck.name} frame={null} size="fan" />
        </span>
      ) : (
        <span className="absolute top-3.5 left-0 h-22.5 w-15.5 rounded-xs border border-dashed border-border" />
      )}
    </div>
  );
}
