import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Database,
  HardDrive,
  Heart,
  HelpCircle,
  History,
  LayoutGrid,
  Layers,
  Plus,
  Redo2,
  Settings,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  isRunning,
  useDeckBanlistAlerts,
  usePriceAlerts,
  type PriceAlert,
  useSettings,
  useWants,
  useAppInfo,
  useDatabaseStatus,
  useDecks,
  useCollectionSummary,
  useHistory,
  useImportJobs,
  useRedo,
  useUndo,
} from "@/api/queries";
import type { AffectedDeck } from "@/bindings";
import { Logo } from "@/components/layout/Logo";
import { UiStateProvider, useUiState } from "@/components/layout/UiState";
import { useSpace } from "@/components/layout/useSpace";
import { SPACE_SHORTCUTS, useSpaceShortcuts } from "@/components/layout/useSpaceShortcuts";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Alert, Progress } from "@/components/ui/misc";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { useStoredWidths } from "@/lib/storedWidths";
import { CardFormSheet } from "@/features/card-form/CardFormSheet";
import { CollectionSidebar, CollectionSearchField } from "@/features/collection/CollectionSidebar";
import { DatabaseSidebar, DatabaseSearchField } from "@/features/database/DatabaseSidebar";
import { DecksSidebar, DeckSearchField } from "@/features/decks/DecksSidebar";
import { DeckSessionProvider, useDeckSession } from "@/features/decks/session";
import { ExportDeckDialog } from "@/features/decks/ExportDeckDialog";
import { ImportDeckDialog } from "@/features/decks/ImportDeckDialog";
import { HelpDialog } from "@/features/help/HelpDialog";
import { HistoryDialog } from "@/features/history/HistoryDialog";
import { ScanInboxButton } from "@/features/scan/ScanInbox";
import { CloseGuard } from "@/features/shell/CloseGuard";
import { notifyInfo } from "@/api/notify";
import { PriceMovesDialog } from "@/features/value/PriceMovesDialog";
import { WantDialog } from "@/features/wants/WantDialog";
import { UpdateBanner } from "@/features/shell/UpdateBanner";
import { useUndoShortcuts } from "@/features/history/useUndoShortcuts";
import { jobPercent } from "@/features/settings/progress";
import { WelcomeDialog } from "@/features/welcome/WelcomeDialog";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

/** The permanent sidebar (spaces, filters, links) and the content area. */
export function AppShell() {
  return (
    <UiStateProvider>
      <DeckSessionProvider>
        <Shell />
      </DeckSessionProvider>
    </UiStateProvider>
  );
}

/** The sidebar's width: 304 px by default, dragged by its right edge. */
const SIDEBAR_DEFAULT = { sidebar: 304 };
const SIDEBAR_LIMITS = { sidebar: { min: 264, max: 520 } };

function Shell() {
  const { t } = useTranslation();
  const space = useSpace();
  const { widths, setWidth, reset } = useStoredWidths("ygo.layout.sidebar", SIDEBAR_DEFAULT, SIDEBAR_LIMITS);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const fullPage = pathname.startsWith("/settings/themes/");
  // The deck builder lays out its own columns: the deck scrolls, the Database panel beside it.
  const builder = pathname.startsWith("/decks/");
  // The theme editor takes the whole window: it needs the width for its preview.
  if (fullPage) {
    return (
      <div className="flex h-full flex-col">
        <main className="relative min-h-0 flex-1 overflow-auto bg-background">
          <Outlet />
        </main>
        <Overlays />
      </div>
    );
  }
  return (
    <div className="flex h-full">
      <aside
        className="relative flex shrink-0 flex-col border-r border-border bg-paper"
        style={{ width: widths.sidebar }} /* style-check: allow — the width the user dragged */
      >
        <ResizeHandle
          label={t("layout.resizeSidebar")}
          value={widths.sidebar}
          min={SIDEBAR_LIMITS.sidebar.min}
          max={SIDEBAR_LIMITS.sidebar.max}
          onResize={(value) => setWidth("sidebar", value)}
          onReset={() => reset("sidebar")}
        />
        <div className="flex flex-col gap-4 px-5 pt-4 pb-2">
          <Brand />
          <SpaceSwitch />
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {space === "collection" && <CollectionSidebar />}
          {space === "database" && <DatabaseSidebar />}
          {space === "decks" && <DecksSidebar />}
          {(space === null || space === "wants") && <div className="flex-1" />}
        </div>
        <SidebarFooter />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        {builder ? (
          <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
            <Outlet />
          </main>
        ) : (
          <main className="relative min-h-0 flex-1 overflow-auto bg-background px-8 py-6">
            <IntegrityBanner />
            <UpdateBanner />
            <Outlet />
          </main>
        )}
      </div>
      <Overlays />
    </div>
  );
}

/** The core found the database damaged at start-up: say so on every screen. */
function IntegrityBanner() {
  const { t } = useTranslation();
  const info = useAppInfo().data;
  if (!info || info.integrityOk) return null;
  return (
    <Alert
      tone="error"
      icon={<TriangleAlert aria-hidden className="size-4 text-error" />}
      title={t("states.integrity")}
      className="mb-4"
    >
      {t("states.integrityBody")}
    </Alert>
  );
}

function Brand() {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3">
      <Logo />
      <div className="flex flex-col">
        <span className="font-display text-h2 leading-none">{t("app.name")}</span>
        <span className="text-caption text-fg-secondary">{t("app.tagline")}</span>
      </div>
    </div>
  );
}

function SpaceSwitch() {
  const { t } = useTranslation();
  const format = useFormat();
  const summary = useCollectionSummary();
  const status = useDatabaseStatus();
  const decks = useDecks();
  const space = useSpace();
  useSpaceShortcuts();
  const item = (active: boolean) =>
    cn(
      "flex min-w-0 flex-col items-start gap-0.5 rounded-sm px-1.5 py-2 text-left transition-colors",
      active
        ? "border border-border bg-surface-elevated shadow-e2"
        : "border border-transparent text-fg-secondary hover:bg-surface-hover",
    );
  return (
    <nav
      aria-label={t("nav.spaces")}
      className="grid grid-cols-3 gap-1 rounded-md border border-border bg-surface-sunken p-1"
    >
      <Link
        to="/collection"
        className={item(space === "collection")}
        aria-current={space === "collection" ? "page" : undefined}
        aria-keyshortcuts={SPACE_SHORTCUTS[0].keys}
      >
        <span className="flex items-center gap-1 text-caption font-semibold whitespace-nowrap">
          <Layers aria-hidden className="size-3.5 shrink-0 text-primary-text" />
          {t("nav.collectionShort")}
        </span>
        <span className="max-w-full truncate font-mono text-caption whitespace-nowrap text-fg-secondary tabular-nums">
          {t("nav.collectionCount", {
            count: summary.data?.totalCards ?? 0,
            formatted: format.number(summary.data?.totalCards ?? 0),
          })}
        </span>
      </Link>
      <Link
        to="/database"
        className={item(space === "database")}
        aria-current={space === "database" ? "page" : undefined}
        aria-keyshortcuts={SPACE_SHORTCUTS[1].keys}
      >
        <span className="flex items-center gap-1 text-caption font-semibold whitespace-nowrap">
          <Database aria-hidden className="size-3.5 shrink-0 text-primary-text" />
          {t("nav.database")}
        </span>
        <span className="max-w-full truncate font-mono text-caption whitespace-nowrap text-fg-secondary tabular-nums">
          {t("nav.databaseCount", {
            count: status.data?.cards ?? 0,
            formatted: format.number(status.data?.cards ?? 0),
          })}
        </span>
      </Link>
      <Link
        to="/decks"
        className={item(space === "decks")}
        aria-current={space === "decks" ? "page" : undefined}
        aria-keyshortcuts={SPACE_SHORTCUTS[2].keys}
      >
        <span className="flex items-center gap-1 text-caption font-semibold whitespace-nowrap">
          <LayoutGrid aria-hidden className="size-3.5 shrink-0 text-primary-text" />
          {t("nav.decks")}
        </span>
        <span className="max-w-full truncate font-mono text-caption whitespace-nowrap text-fg-secondary tabular-nums">
          {t("nav.decksCount", {
            count: decks.data?.length ?? 0,
            formatted: format.number(decks.data?.length ?? 0),
          })}
        </span>
      </Link>
    </nav>
  );
}

const footerLink =
  "flex h-control-md items-center gap-3 rounded-md px-3 text-body-strong text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg";

function SidebarFooter() {
  const { t } = useTranslation();
  const info = useAppInfo();
  const { setHelpOpen } = useUiState();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const below = useWants(lang).data?.filter((w) => w.below).length ?? 0;
  return (
    <div className="flex flex-col gap-1 border-t border-border p-3">
      <ImportPill />
      <Link to="/wants" className={footerLink} activeProps={{ className: "bg-primary/15 text-primary-text" }}>
        <Heart aria-hidden className="size-5" />
        <span className="flex-1 truncate">{t("nav.wants")}</span>
        {below > 0 && (
          <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-accent/15 px-2 text-caption font-semibold text-accent-text tabular-nums">
            {t("nav.wantsBelow", { count: below })}
          </span>
        )}
      </Link>
      <Link
        to="/settings/$tab"
        params={{ tab: "preferences" }}
        className={footerLink}
        activeProps={{ className: "bg-primary/15 text-primary-text" }}
      >
        <Settings aria-hidden className="size-5" />
        {t("nav.settings")}
      </Link>
      <button type="button" className={footerLink} onClick={() => setHelpOpen(true)}>
        <HelpCircle aria-hidden className="size-5" />
        {t("nav.help")}
      </button>
      {info.data && (
        <span className="flex items-center gap-2 px-3 pt-1 text-caption text-fg-secondary">
          <HardDrive aria-hidden className="size-3.5" />
          <span className="truncate" title={info.data.dataDir}>
            {t("app.localData", { dir: info.data.dataDir })}
          </span>
          <span className="ml-auto shrink-0 font-mono">v{info.data.version}</span>
        </span>
      )}
    </div>
  );
}

/** While an import runs, on every screen: its progress, a link to the Data tab. */
function ImportPill() {
  const { t } = useTranslation();
  const jobs = useImportJobs();
  const running = jobs.data?.find(isRunning);
  if (!running) return null;
  const percent = Math.round(jobPercent(running));
  return (
    <Link
      to="/settings/$tab"
      params={{ tab: "data" }}
      className="mb-1 flex flex-col gap-1.5 rounded-md border border-primary/45 bg-primary/12 px-3 py-2 text-caption text-primary-text"
    >
      <span className="font-semibold">{t("nav.importRunning", { percent })}</span>
      <Progress value={percent} label={t("nav.importRunning", { percent })} />
    </Link>
  );
}

function TopBar() {
  const { t } = useTranslation();
  const space = useSpace();
  const navigate = useNavigate();
  const { openCardForm, openWantForm, setHistoryOpen } = useUiState();
  const { openDeck } = useDeckSession();
  const history = useHistory();
  const undo = useUndo();
  const redo = useRedo();
  const status = useDatabaseStatus();
  const pending = undo.isPending || redo.isPending;
  // While a deck is open, undo and redo act on it, not on the collection.
  const canUndo = openDeck ? openDeck.canUndo : Boolean(history.data?.canUndo) && !pending;
  const canRedo = openDeck ? openDeck.canRedo : Boolean(history.data?.canRedo) && !pending;
  useUndoShortcuts({ canUndo, canRedo, deck: openDeck });
  const databaseEmpty = status.data?.cards === 0;
  const undoLabel = openDeck ? t("topbar.undoDeck") : t("topbar.undo");
  const redoLabel = openDeck ? t("topbar.redoDeck") : t("topbar.redo");

  return (
    <header className="flex h-topbar shrink-0 items-center gap-4 border-b border-border bg-background px-8">
      <div className="flex min-w-0 flex-1 items-center">
        {space === "collection" && <CollectionSearchField />}
        {space === "database" && <DatabaseSearchField disabled={databaseEmpty} />}
        {space === "decks" && openDeck && <DeckSearchField disabled={databaseEmpty} />}
      </div>
      <div className="flex items-center gap-1 rounded-md border border-border p-1">
        <IconButton
          label={undoLabel}
          hint={canUndo ? undoLabel : t("topbar.nothingToUndo")}
          disabled={!canUndo}
          onClick={() => (openDeck ? openDeck.undo() : undo.mutate())}
        >
          <Undo2 aria-hidden className="size-5" />
        </IconButton>
        <IconButton
          label={redoLabel}
          hint={canRedo ? redoLabel : t("topbar.nothingToRedo")}
          disabled={!canRedo}
          onClick={() => (openDeck ? openDeck.redo() : redo.mutate())}
        >
          <Redo2 aria-hidden className="size-5" />
        </IconButton>
        <IconButton label={t("topbar.history")} onClick={() => setHistoryOpen(true)}>
          <History aria-hidden className="size-5" />
        </IconButton>
      </div>
      <ScanInboxButton />
      {space === "decks" ? (
        <Button size="lg" onClick={() => void navigate({ to: "/decks/nouveau" })}>
          <Plus aria-hidden className="size-5" />
          {t("topbar.newDeck")}
        </Button>
      ) : space === "wants" ? (
        <Button size="lg" onClick={() => openWantForm()} disabled={databaseEmpty}>
          <Plus aria-hidden className="size-5" />
          {t("topbar.addWant")}
        </Button>
      ) : (
        <Button size="lg" onClick={() => openCardForm()} disabled={databaseEmpty}>
          <Plus aria-hidden className="size-5" />
          {t("topbar.addCard")}
        </Button>
      )}
    </header>
  );
}

function Overlays() {
  return (
    <>
      <CardFormSheet />
      <WantDialog />
      <PriceAlerts />
      <PriceMovesDialog />
      <DeckBanlistAlerts />
      <HistoryDialog />
      <WelcomeDialog />
      <HelpDialog />
      <ImportDeckDialog />
      <ExportDeckDialog />
      <CloseGuard />
    </>
  );
}

/**
 * When a price update completes, one toast: the cards of the collection that moved by at least
 * the threshold (« Voir » opens them) and the wants it brought under their maximum (« Voir la
 * liste »), whichever it has to say, both in the same toast when it has both.
 */
function PriceAlerts() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setPriceMovesOpen } = useUiState();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const announce = useCallback(
    ({ newlyBelow, moves }: PriceAlert) => {
      const openWants = { label: t("wants.toast.open"), onClick: () => void navigate({ to: "/wants" }) };
      if (!moves) {
        notifyInfo(t("wants.toast.alert", { count: newlyBelow }), {
          description: t("wants.toast.alertBody"),
          action: openWants,
        });
        return;
      }
      const up = moves.moves.filter((m) => m.currentCents > m.previousCents).length;
      const counts = t("priceMoves.toastBody", { up, down: moves.moves.length - up });
      notifyInfo(t("priceMoves.toast", { count: moves.moves.length, percent: moves.percent }), {
        description: newlyBelow > 0 ? `${counts} ${t("wants.toast.alert", { count: newlyBelow })}.` : counts,
        // With both, the buttons name what each opens.
        action: {
          label: t(newlyBelow > 0 ? "priceMoves.openMoves" : "priceMoves.open"),
          onClick: () => setPriceMovesOpen(true),
        },
        secondAction: newlyBelow > 0 ? { ...openWants, label: t("priceMoves.openWants") } : undefined,
      });
    },
    [t, navigate, setPriceMovesOpen],
  );
  usePriceAlerts(lang, announce);
  return null;
}

/** When an import of the Database makes decks illegal: a toast that leads to them. */
function DeckBanlistAlerts() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const announce = useCallback(
    (decks: AffectedDeck[]) => {
      const [only] = decks;
      notifyInfo(t("decks.banlistAlert.toast", { count: decks.length }), {
        description:
          decks.length === 1 && only
            ? t("decks.banlistAlert.toastOne", { name: only.name })
            : t("decks.banlistAlert.toastMany", { names: decks.map((d) => d.name).join(", ") }),
        action: {
          label: t("decks.banlistAlert.open"),
          onClick: () =>
            decks.length === 1 && only
              ? void navigate({ to: "/decks/$deckId", params: { deckId: only.id } })
              : void navigate({ to: "/decks" }),
        },
      });
    },
    [t, navigate],
  );
  useDeckBanlistAlerts(announce);
  return null;
}
