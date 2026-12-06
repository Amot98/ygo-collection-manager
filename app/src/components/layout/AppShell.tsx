import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import {
  Database,
  HardDrive,
  HelpCircle,
  History,
  Layers,
  Plus,
  Redo2,
  Settings,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  isRunning,
  useAppInfo,
  useCatalogueStatus,
  useCollectionSummary,
  useHistory,
  useImportJobs,
  useRedo,
  useUndo,
} from "@/api/queries";
import { Logo } from "@/components/layout/Logo";
import { UiStateProvider, useUiState } from "@/components/layout/UiState";
import { useSpace } from "@/components/layout/useSpace";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Alert, Progress } from "@/components/ui/misc";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { useStoredWidths } from "@/lib/storedWidths";
import { CardFormSheet } from "@/features/card-form/CardFormSheet";
import { CollectionSidebar, CollectionSearchField } from "@/features/collection/CollectionSidebar";
import { DatabaseSidebar, DatabaseSearchField } from "@/features/database/DatabaseSidebar";
import { HelpDialog } from "@/features/help/HelpDialog";
import { HistoryDialog } from "@/features/history/HistoryDialog";
import { CloseGuard } from "@/features/shell/CloseGuard";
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
      <Shell />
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
  const fullPage = useRouterState({ select: (s) => s.location.pathname.startsWith("/settings/themes/") });
  // The theme editor takes the whole window: it needs the width for its preview.
  if (fullPage) {
    return (
      <div className="flex h-full flex-col">
        <main className="min-h-0 flex-1 overflow-auto bg-background">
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
          {space === null && <div className="flex-1" />}
        </div>
        <SidebarFooter />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="min-h-0 flex-1 overflow-auto bg-background px-8 py-6">
          <IntegrityBanner />
          <UpdateBanner />
          <Outlet />
        </main>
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
  const status = useCatalogueStatus();
  const space = useSpace();
  const item = (active: boolean) =>
    cn(
      "flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-sm px-2 py-2 text-left transition-colors",
      active
        ? "border border-border bg-surface-elevated shadow-e2"
        : "border border-transparent text-fg-secondary hover:bg-surface-hover",
    );
  return (
    <nav
      aria-label={t("nav.spaces")}
      className="flex gap-1 rounded-md border border-border bg-surface-sunken p-1"
    >
      <Link
        to="/collection"
        className={item(space === "collection")}
        aria-current={space === "collection" ? "page" : undefined}
      >
        <span className="flex items-center gap-1.5 text-body-strong whitespace-nowrap">
          <Layers aria-hidden className="size-4 text-primary-text" />
          {t("nav.collection")}
        </span>
        <span className="font-mono text-caption text-fg-secondary tabular-nums">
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
      >
        <span className="flex items-center gap-1.5 text-body-strong whitespace-nowrap">
          <Database aria-hidden className="size-4 text-primary-text" />
          {t("nav.database")}
        </span>
        <span className="font-mono text-caption text-fg-secondary tabular-nums">
          {t("nav.databaseCount", {
            count: status.data?.cards ?? 0,
            formatted: format.number(status.data?.cards ?? 0),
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
  return (
    <div className="flex flex-col gap-1 border-t border-border p-3">
      <ImportPill />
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
  const { openCardForm, setHistoryOpen } = useUiState();
  const history = useHistory();
  const undo = useUndo();
  const redo = useRedo();
  const status = useCatalogueStatus();
  const pending = undo.isPending || redo.isPending;
  const canUndo = Boolean(history.data?.canUndo) && !pending;
  const canRedo = Boolean(history.data?.canRedo) && !pending;
  useUndoShortcuts({ canUndo, canRedo });
  const catalogueEmpty = status.data?.cards === 0;

  return (
    <header className="flex h-topbar shrink-0 items-center gap-4 border-b border-border bg-background px-8">
      <div className="flex min-w-0 flex-1 items-center">
        {space === "collection" && <CollectionSearchField />}
        {space === "database" && <DatabaseSearchField disabled={catalogueEmpty} />}
      </div>
      <div className="flex items-center gap-1 rounded-md border border-border p-1">
        <IconButton
          label={t("topbar.undo")}
          hint={canUndo ? t("topbar.undo") : t("topbar.nothingToUndo")}
          disabled={!canUndo}
          onClick={() => undo.mutate()}
        >
          <Undo2 aria-hidden className="size-5" />
        </IconButton>
        <IconButton
          label={t("topbar.redo")}
          hint={canRedo ? t("topbar.redo") : t("topbar.nothingToRedo")}
          disabled={!canRedo}
          onClick={() => redo.mutate()}
        >
          <Redo2 aria-hidden className="size-5" />
        </IconButton>
        <IconButton label={t("topbar.history")} onClick={() => setHistoryOpen(true)}>
          <History aria-hidden className="size-5" />
        </IconButton>
      </div>
      <Button size="lg" onClick={() => openCardForm()} disabled={catalogueEmpty}>
        <Plus aria-hidden className="size-5" />
        {t("topbar.addCard")}
      </Button>
    </header>
  );
}

function Overlays() {
  return (
    <>
      <CardFormSheet />
      <HistoryDialog />
      <WelcomeDialog />
      <HelpDialog />
      <CloseGuard />
    </>
  );
}
