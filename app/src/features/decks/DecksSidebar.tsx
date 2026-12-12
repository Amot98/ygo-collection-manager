import { Link, useNavigate, useParams, useRouterState, useSearch } from "@tanstack/react-router";
import { CircleCheck, Plus, Search, TriangleAlert, Upload } from "lucide-react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DeckSummary_Serialize as DeckSummary } from "@/bindings";
import { useDecks } from "@/api/queries";
import { CardThumb } from "@/components/domain/CardThumb";
import { SearchField } from "@/components/layout/SearchField";
import { SearchSyntaxHint } from "@/components/layout/SearchSyntaxHint";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { issueSummary } from "@/features/decks/messages";
import { useDeckSession } from "@/features/decks/session";
import { cn } from "@/lib/cn";

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The top bar's search while a deck is open: it feeds the Database panel. */
export function DeckSearchField({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  const search = useSearch({ strict: false }) as { q?: string };
  const navigate = useNavigate();
  const onSearch = useCallback(
    (q: string) =>
      void navigate({
        to: ".",
        search: (s: Record<string, unknown>) => ({ ...s, q: q || undefined }),
        replace: true,
      }),
    [navigate],
  );
  return (
    <SearchField
      value={search.q ?? ""}
      onSearch={onSearch}
      placeholder={disabled ? t("topbar.searchDisabled") : t("topbar.searchDeck")}
      hint={<SearchSyntaxHint exactName />}
      disabled={disabled}
    />
  );
}

/** The Decks space's sidebar: the decks, filtered by name, the open one highlighted. */
export function DecksSidebar() {
  const { t } = useTranslation();
  const decks = useDecks();
  const { setImportOpen, openDeck } = useDeckSession();
  const params = useParams({ strict: false }) as { deckId?: string };
  const creating = useRouterState({ select: (s) => s.location.pathname === "/decks/nouveau" });
  const [filter, setFilter] = useState("");
  const shown = (decks.data ?? []).filter(
    (d) => !filter.trim() || fold(d.name).includes(fold(filter.trim())),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 pt-2">
      <div className="flex items-center gap-1">
        <h2 className="flex-1 text-body-strong whitespace-nowrap">{t("decks.title")}</h2>
        <Button variant="text" size="sm" className="gap-1.5 px-2" onClick={() => setImportOpen(true)}>
          <Upload aria-hidden className="size-4" />
          {t("decks.import")}
        </Button>
        <Link
          to="/decks/nouveau"
          className="inline-flex h-control-sm items-center gap-1.5 rounded-md bg-primary/15 px-2.5 text-body-strong text-primary-text hover:bg-primary/22"
        >
          <Plus aria-hidden className="size-4" />
          {t("decks.new")}
        </Link>
      </div>
      <label className="relative block">
        <span className="sr-only">{t("decks.filter")}</span>
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-secondary"
        />
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t("decks.filter")}
          className="h-control-md w-full rounded-md border border-border bg-field pr-3 pl-9 text-body text-fg placeholder:text-fg-disabled focus-visible:border-border-active"
        />
      </label>
      <nav
        aria-label={t("decks.title")}
        className="relative -mx-2 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-3"
      >
        {creating && openDeck && openDeck.deckId === null && (
          <DeckRowShell active name={openDeck.name || t("decks.defaultName")} dirty={openDeck.dirty}>
            <span className="text-caption text-fg-secondary">{t("decks.builder.notSavedYet")}</span>
          </DeckRowShell>
        )}
        {decks.isPending &&
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="mx-2 h-14 rounded-md" />)}
        {decks.isError && <p className="px-2 text-caption text-error">{t("decks.loadError")}</p>}
        {decks.data && shown.length === 0 && filter.trim() && (
          <p className="px-2 text-caption text-fg-secondary">{t("decks.noMatch", { q: filter.trim() })}</p>
        )}
        {shown.map((deck) => (
          <DeckRow
            key={deck.id}
            deck={deck}
            active={params.deckId === deck.id}
            dirty={openDeck?.deckId === deck.id && openDeck.dirty}
          />
        ))}
      </nav>
    </div>
  );
}

function DeckRow({ deck, active, dirty }: { deck: DeckSummary; active: boolean; dirty: boolean }) {
  const { t } = useTranslation();
  const problem = deck.issues[0];
  return (
    <Link
      to="/decks/$deckId"
      params={{ deckId: deck.id }}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-md px-2 py-2 transition-colors",
        active ? "bg-primary/15" : "hover:bg-surface-hover",
      )}
    >
      {deck.coverPasscode != null ? (
        <CardThumb passcode={deck.coverPasscode} name={deck.name} frame={null} />
      ) : (
        <span aria-hidden className="h-11 w-7.5 shrink-0 rounded-xs border border-dashed border-border" />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn("truncate text-body-strong", active && "text-primary-text")}>{deck.name}</span>
        <span className="flex items-baseline gap-2 text-caption text-fg-secondary">
          <span
            className="shrink-0 whitespace-nowrap tabular-nums"
            title={t("decks.mainCountTitle", { ...deck.counts })}
          >
            {t("decks.mainCount", { count: deck.counts.main })}
          </span>
          <span className={cn("truncate", problem && "text-warning")}>
            {problem ? issueSummary(t, problem) : t("decks.advanced")}
          </span>
        </span>
      </span>
      {dirty && (
        <span
          role="img"
          aria-label={t("decks.unsaved")}
          title={t("decks.unsaved")}
          className="size-2 shrink-0 rounded-full bg-accent"
        />
      )}
      {problem ? (
        <TriangleAlert
          role="img"
          aria-label={t("decks.issues", { count: deck.issues.length })}
          className="size-4 shrink-0 text-warning"
        />
      ) : (
        <CircleCheck role="img" aria-label={t("decks.valid")} className="size-4 shrink-0 text-success" />
      )}
    </Link>
  );
}

function DeckRowShell({
  name,
  active,
  dirty,
  children,
}: {
  name: string;
  active: boolean;
  dirty: boolean;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div
      aria-current={active ? "page" : undefined}
      className="flex items-center gap-3 rounded-md bg-primary/15 px-2 py-2"
    >
      <span aria-hidden className="h-11 w-7.5 shrink-0 rounded-xs border border-dashed border-border" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body-strong text-primary-text">{name}</span>
        {children}
      </span>
      {dirty && (
        <span
          role="img"
          aria-label={t("decks.unsaved")}
          title={t("decks.unsaved")}
          className="size-2 shrink-0 rounded-full bg-accent"
        />
      )}
    </div>
  );
}
