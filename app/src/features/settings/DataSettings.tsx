import * as Collapsible from "@radix-ui/react-collapsible";
import { Link, useSearch } from "@tanstack/react-router";
import {
  BellRing,
  ChevronRight,
  CircleCheck,
  CloudDownload,
  CircleSlash,
  CircleX,
  Clock,
  Download,
  ExternalLink,
  FileUp,
  FolderOpen,
  Info,
  Loader2,
  RotateCcw,
  Square,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  ImportJob_Serialize as ImportJob,
  ImportStatus,
  StageProgress_Serialize as StageProgress,
} from "@/bindings";
import {
  isRunning,
  useCancelImport,
  useCollectionSummary,
  useDatabaseStatus,
  useDownloadPrices,
  useImportJobs,
  useImportPrices,
  useInspectPriceFile,
  useSettings,
  useStartDatabaseImport,
  useUpdateSettings,
} from "@/api/queries";
import { useUiState } from "@/components/layout/UiState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Alert, Progress } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { openExternal } from "@/lib/external";
import { onFilesDropped, pickFileToOpen, pickFilesToOpen } from "@/lib/files";
import { DatabaseImport } from "@/features/settings/DatabaseImport";
import {
  SLOTS,
  SLOT_KIND,
  allPlaced,
  fileName,
  placeFiles,
  type Slot,
  type SlotState,
  type Slots,
} from "@/features/settings/priceFiles";
import { jobPercent } from "@/features/settings/progress";
import { useFormat } from "@/lib/format";

/** Paramètres › Données: the Database import, the price import, and their tasks. */
export function DataSettings() {
  const { scope, passcode } = useSearch({ from: "/settings/$tab" });
  return (
    <div className="flex flex-col gap-6">
      <DatabaseImport
        key={`${scope ?? ""}-${passcode ?? ""}`}
        initialScope={scope}
        initialPasscode={passcode}
      />
      <PriceImport />
      <Jobs />
    </div>
  );
}

const SLOT_FILE: Record<Slot, string> = {
  priceGuide: "price_guide",
  singles: "products_singles",
  nonSingles: "products_nonsingles",
};
const SLOT_FALLBACK: Record<Slot, string> = {
  priceGuide: "C:/price_guide_3.json",
  singles: "C:/products_singles_3.json",
  nonSingles: "C:/products_nonsingles_3.json",
};
/** Where Cardmarket publishes each file for Yu-Gi-Oh! (game 3); allowed in the capabilities. */
const CARDMARKET_FILES = "https://downloads.s3.cardmarket.com/productCatalog";
const SLOT_URL: Record<Slot, string> = {
  priceGuide: `${CARDMARKET_FILES}/priceGuide/price_guide_3.json`,
  singles: `${CARDMARKET_FILES}/productList/products_singles_3.json`,
  nonSingles: `${CARDMARKET_FILES}/productList/products_nonsingles_3.json`,
};

/**
 * The three files, chosen together or dropped on the window, each put in its slot by what the
 * core reads in it; when one gesture brings all three, the import starts at once. A slot can
 * still be filled on its own, and then says when its file is of another kind.
 */
function PriceImport() {
  const { t } = useTranslation();
  const jobs = useImportJobs();
  const inspect = useInspectPriceFile();
  const importPrices = useImportPrices();
  const [slots, setSlots] = useState<Slots>({});
  const [unreadable, setUnreadable] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [manual, setManual] = useState(false);
  const download = useDownloadPrices();
  const format = useFormat();
  const pricesAt = useCollectionSummary().data?.pricesUpdatedAt;
  // Prices are matched to the Database's sets: without it, nothing would be priced.
  const noDatabase = useDatabaseStatus().data?.cards === 0;
  const running = Boolean(jobs.data?.some((j) => j.kind === "PRICES" && isRunning(j)));
  const ready = allPlaced(slots);

  const start = (files: Slots) =>
    importPrices.mutate({
      priceGuidePath: files.priceGuide?.path ?? "",
      singlesPath: files.singles?.path ?? "",
      nonSinglesPath: files.nonSingles?.path ?? "",
    });

  const place = async (paths: string[]) => {
    const inspected = await Promise.all(
      paths.map((path) =>
        inspect.mutateAsync(path).then(
          (info) => ({ path, info }),
          () => ({ path, info: null }),
        ),
      ),
    );
    setManual(true);
    const placed = placeFiles(slots, inspected);
    setSlots(placed.slots);
    setUnreadable(placed.unreadable);
    const complete = SLOTS.every((slot) => inspected.some((f) => f.info?.kind === SLOT_KIND[slot]));
    if (complete && !running && !importPrices.isPending) start(placed.slots);
  };

  // The drop listener is registered once and calls the latest `place`.
  const placeLatest = useRef(place);
  useEffect(() => {
    placeLatest.current = place;
  });
  useEffect(
    () => onFilesDropped({ over: setDragging, drop: (paths) => void placeLatest.current(paths) }),
    [],
  );

  const chooseAll = async () => {
    const paths = await pickFilesToOpen(
      [{ name: t("data.jsonFiles"), extensions: ["json"] }],
      SLOTS.map((slot) => SLOT_FALLBACK[slot]),
    );
    if (paths.length) await place(paths);
  };

  const choose = async (slot: Slot) => {
    const path = await pickFileToOpen(
      [{ name: t("data.jsonFiles"), extensions: ["json"] }],
      SLOT_FALLBACK[slot],
    );
    if (!path) return;
    inspect.mutate(path, {
      onSuccess: (info) =>
        setSlots((s) => ({
          ...s,
          [slot]: {
            path,
            info,
            error:
              info.kind === SLOT_KIND[slot]
                ? null
                : t("data.wrongKind", {
                    detected: t(`data.kinds.${info.kind}`),
                    expected: t(`data.slots.${slot}`),
                  }),
          },
        })),
      onError: () => setSlots((s) => ({ ...s, [slot]: { path, info: null, error: t("data.unreadable") } })),
    });
  };

  return (
    <section
      aria-labelledby="price-import"
      className="flex flex-col rounded-md border border-border bg-paper"
    >
      <div className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="price-import" className="text-h3 font-semibold">
              {t("data.pricesTitle")}
            </h2>
            <p className="text-caption text-fg-secondary">{t("data.pricesSubtitle")}</p>
          </div>
          <span
            className={cn(
              "ml-auto inline-flex h-6 items-center gap-1 rounded-full border px-2 text-caption font-semibold",
              pricesAt
                ? "border-success/45 bg-success/12 text-success"
                : "border-warning/45 bg-warning/12 text-warning",
            )}
          >
            {pricesAt ? (
              <CircleCheck aria-hidden className="size-3.5" />
            ) : (
              <TriangleAlert aria-hidden className="size-3.5" />
            )}
            {pricesAt ? t("data.pricesOf", { date: format.date(pricesAt) }) : t("data.pricesNever")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-4 rounded-md border border-border bg-surface px-5 py-4">
          <CloudDownload aria-hidden className="size-6 shrink-0 text-primary-text" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="text-body">{t("data.downloadBody")}</p>
            {noDatabase && <p className="text-caption text-warning">{t("data.needsDatabase")}</p>}
          </div>
          <Button
            disabled={running || noDatabase}
            loading={download.isPending}
            onClick={() => download.mutate()}
          >
            <Download aria-hidden className="size-4" />
            {running ? t("data.running") : t("data.downloadPrices")}
          </Button>
        </div>
        <PriceAlertThreshold />
        <Collapsible.Root open={manual} onOpenChange={setManual} className="flex flex-col gap-4">
          <Collapsible.Trigger className="flex items-center gap-2 self-start text-body-strong text-primary-text hover:underline">
            <ChevronRight aria-hidden className={cn("size-4 transition-transform", manual && "rotate-90")} />
            {t("data.fromFiles")}
          </Collapsible.Trigger>
          <Collapsible.Content className="flex flex-col gap-4">
            <Alert
              tone="info"
              icon={<Info aria-hidden className="size-4 text-info" />}
              title={t("data.pricesWhere")}
            >
              {t("data.pricesWhereBody")}
            </Alert>
            <div
              className={cn(
                "flex items-center gap-4 rounded-md border-2 border-dashed px-5 py-4 transition-colors",
                dragging ? "border-primary bg-primary/8" : "border-border",
              )}
            >
              <FileUp
                aria-hidden
                className={cn("size-6 shrink-0", dragging ? "text-primary-text" : "text-fg-secondary")}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-body-strong">{dragging ? t("data.dropNow") : t("data.dropFiles")}</span>
                <span className="text-caption text-fg-secondary">{t("data.dropHint")}</span>
              </div>
              <Button variant="tonal" disabled={running} onClick={() => void chooseAll()}>
                <FolderOpen aria-hidden className="size-4" />
                {t("data.chooseFiles")}
              </Button>
            </div>
            {unreadable.length > 0 && (
              <Alert
                tone="error"
                icon={<TriangleAlert aria-hidden className="size-4 text-error" />}
                title={t("data.notPriceFiles", { count: unreadable.length })}
              >
                {unreadable.map(fileName).join(", ")}
              </Alert>
            )}
            <div className="flex flex-col gap-2">
              {SLOTS.map((slot) => (
                <PriceSlot key={slot} slot={slot} state={slots[slot]} onChoose={() => void choose(slot)} />
              ))}
            </div>
          </Collapsible.Content>
        </Collapsible.Root>
      </div>
      {manual && (
        <footer className="flex flex-wrap items-center gap-4 rounded-b-md border-t border-border bg-surface-sunken px-5 py-3">
          <Button
            className="ml-auto"
            disabled={!ready || running}
            loading={importPrices.isPending}
            onClick={() => start(slots)}
          >
            <Download aria-hidden className="size-4" />
            {running ? t("data.running") : t("data.importPrices")}
          </Button>
        </footer>
      )}
    </section>
  );
}

const PERCENT_MIN = 1;
const PERCENT_MAX = 1000;

/**
 * How far a card of the collection must move at a price update to be announced, and the moves of
 * the last update. The threshold is saved as it is typed, once it is in range.
 */
function PriceAlertThreshold() {
  const { t } = useTranslation();
  const { setPriceMovesOpen } = useUiState();
  const saved = useSettings().data?.priceAlertPercent ?? 10;
  const update = useUpdateSettings();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? String(saved);
  const invalid = value === "" || Number(value) < PERCENT_MIN || Number(value) > PERCENT_MAX;
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-md border border-border bg-surface px-5 py-4">
      <BellRing aria-hidden className="size-6 shrink-0 text-primary-text" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <label htmlFor="price-alert-percent" className="text-body">
            {t("data.alertThreshold")}
          </label>
          <span className="inline-flex items-center gap-1.5">
            <Input
              id="price-alert-percent"
              inputMode="numeric"
              aria-invalid={invalid}
              aria-describedby="price-alert-hint"
              value={value}
              className="h-control-sm w-16 font-mono tabular-nums"
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
                setDraft(digits);
                const next = Number(digits);
                if (digits && next >= PERCENT_MIN && next <= PERCENT_MAX && next !== saved)
                  update.mutate({ priceAlertPercent: next });
              }}
              onBlur={() => setDraft(null)}
            />
            <span aria-hidden className="text-body">
              %
            </span>
          </span>
        </span>
        <span id="price-alert-hint" className={cn("text-caption", invalid ? "text-error" : "text-fg-secondary")}>
          {t("data.alertThresholdHint", { min: PERCENT_MIN, max: PERCENT_MAX })}
        </span>
      </div>
      <Button variant="outlined" onClick={() => setPriceMovesOpen(true)}>
        {t("data.showMoves")}
      </Button>
    </div>
  );
}

function PriceSlot({
  slot,
  state,
  onChoose,
}: {
  slot: Slot;
  state: SlotState | undefined;
  onChoose: () => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const name = state ? fileName(state.path) : undefined;
  const Icon = state?.error ? TriangleAlert : state?.info ? CircleCheck : Upload;
  return (
    <div
      role="group"
      aria-label={t(`data.slots.${slot}`)}
      className={cn(
        "flex items-center gap-3 rounded-md border px-4 py-3",
        state?.error
          ? "border-error bg-error/8"
          : state?.info
            ? "border-success/45 bg-success/8"
            : "border-dashed border-border",
      )}
    >
      <Icon
        aria-hidden
        className={cn(
          "size-4 shrink-0",
          state?.error ? "text-error" : state?.info ? "text-success" : "text-fg-secondary",
        )}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-body-strong">{t(`data.slots.${slot}`)}</span>
        {!state && <span className="font-mono text-code text-fg-secondary">{SLOT_FILE[slot]}</span>}
        {state && !state.error && (
          <span className="truncate font-mono text-code text-fg-secondary">
            {name}
            {state.info && (
              <span className="font-sans">
                {" "}
                ·{" "}
                {t("data.fileRows", {
                  rows: format.number(state.info.rows),
                  date: format.date(state.info.createdAt),
                })}
              </span>
            )}
          </span>
        )}
        {state?.error && (
          <span role="alert" className="text-caption text-error">
            « {name} » · {state.error}
          </span>
        )}
      </div>
      <Button
        size="sm"
        variant="text"
        aria-label={t("data.downloadFile", { file: t(`data.slots.${slot}`) })}
        onClick={() => openExternal(SLOT_URL[slot])}
      >
        <ExternalLink aria-hidden className="size-4" />
        {t("data.download")}
      </Button>
      <Button size="sm" variant="text" onClick={onChoose}>
        {state ? t("data.changeFile") : t("data.chooseFile")}
      </Button>
    </div>
  );
}

function Jobs() {
  const { t } = useTranslation();
  const jobs = useImportJobs();
  const list = jobs.data ?? [];
  return (
    <section aria-labelledby="import-jobs" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h2 id="import-jobs" className="text-h3 font-semibold">
          {t("data.jobsTitle")}
        </h2>
        <span className="text-caption text-fg-secondary">{t("data.jobsHint")}</span>
      </div>
      {list.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-4 text-body text-fg-secondary">
          {t("data.noJobs")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((job) => (
            <li key={job.id}>
              <ImportTaskCard job={job} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const STATUS_TONE: Record<ImportStatus, string> = {
  PENDING: "border-border text-fg-secondary",
  RUNNING: "border-primary/45 bg-primary/12 text-primary-text",
  COMPLETED: "border-success/45 bg-success/12 text-success",
  FAILED: "border-error/45 bg-error/12 text-error",
  CANCELLED: "border-warning/45 bg-warning/12 text-warning",
  SKIPPED: "border-border text-fg-secondary",
};

export function StatusChip({ status }: { status: ImportStatus }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-full border px-2 text-caption font-semibold",
        STATUS_TONE[status],
      )}
    >
      {t(`data.status.${status}`)}
    </span>
  );
}

/** One import: its stages with progress and tallies, stop while it runs, relaunch after. */
export function ImportTaskCard({ job }: { job: ImportJob }) {
  const { t } = useTranslation();
  const format = useFormat();
  const cancel = useCancelImport();
  const restart = useStartDatabaseImport();
  const redownload = useDownloadPrices();
  const running = isRunning(job);
  // A price import stops until it writes its prices (one transaction); a download is relaunched.
  const writingPrices = job.stages.some((s) => s.stage === "PRICES" && s.status === "RUNNING");
  const downloaded = job.stages.some((s) => s.stage === "DOWNLOAD");
  const failedOrStopped = job.status === "FAILED" || job.status === "CANCELLED";
  const target =
    job.scope === "SET"
      ? t("data.target.SET", { code: job.setCode ?? "" })
      : job.scope === "CARD"
        ? t("data.target.CARD", { passcode: job.passcode ?? "" })
        : job.scope
          ? t(`data.scopes.${job.scope}`)
          : null;
  const percent = jobPercent(job);
  const title = t(`data.kinds2.${job.kind}`);

  return (
    <article aria-label={title} className="flex flex-col gap-3 rounded-md border border-border bg-paper p-5">
      <header className="flex flex-wrap items-start gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <h3 className="text-body-strong">{title}</h3>
            <StatusChip status={job.status} />
          </span>
          {target && <span className="text-caption text-fg-secondary">{target}</span>}
        </div>
        <div className="ml-auto flex gap-2">
          {running && !writingPrices && (
            <Button
              size="sm"
              variant="danger"
              disabled={job.cancelRequested}
              loading={cancel.isPending}
              onClick={() => cancel.mutate(job.id)}
            >
              <Square aria-hidden className="size-3.5" />
              {job.cancelRequested ? t("data.stopping") : t("data.stop")}
            </Button>
          )}
          {!running && job.kind === "PRICES" && downloaded && failedOrStopped && (
            <Button
              size="sm"
              variant="outlined"
              loading={redownload.isPending}
              onClick={() => redownload.mutate()}
            >
              <RotateCcw aria-hidden className="size-3.5" />
              {t("data.relaunch")}
            </Button>
          )}
          {!running && job.kind === "DATABASE" && job.scope && failedOrStopped && (
            <Button
              size="sm"
              variant="outlined"
              loading={restart.isPending}
              onClick={() =>
                restart.mutate({
                  scope: job.scope ?? "DATABASE",
                  setCode: job.setCode,
                  passcode: job.passcode,
                  force: job.force,
                })
              }
            >
              <RotateCcw aria-hidden className="size-3.5" />
              {t("data.relaunch")}
            </Button>
          )}
        </div>
      </header>
      <div className="flex items-center gap-4">
        <Progress value={percent} tone={STAGE_TONE[job.status]} label={title} className="flex-1" />
        <span className="w-12 text-right font-mono text-code tabular-nums">{Math.round(percent)} %</span>
      </div>
      <span className="flex items-center gap-1.5 text-caption text-fg-secondary">
        <Clock aria-hidden className="size-3.5" />
        {t("data.started", { time: format.dateTime(job.startedAt) })}
        {job.durationMs != null && ` · ${t("data.duration", { value: format.duration(job.durationMs) })}`}
      </span>
      <ol className="flex flex-col divide-y divide-border border-t border-border">
        {job.stages.map((stage) => (
          <StageRow key={stage.stage} stage={stage} />
        ))}
      </ol>
      {job.status === "FAILED" && job.error && (
        <Alert tone="error" icon={<TriangleAlert aria-hidden className="size-4 text-error" />}>
          {job.error}
        </Alert>
      )}
      {job.affectedDecks.length > 0 && (
        <Alert
          tone="warning"
          icon={<TriangleAlert aria-hidden className="size-4 text-warning" />}
          title={t("decks.banlistAlert.title", { count: job.affectedDecks.length })}
        >
          <ul className="flex flex-col gap-1">
            {job.affectedDecks.map((deck) => (
              <li key={deck.id}>
                <Link
                  to="/decks/$deckId"
                  params={{ deckId: deck.id }}
                  className="text-body-strong text-primary-text hover:underline"
                >
                  {deck.name}
                </Link>
                <span className="text-caption text-fg-secondary">
                  {" "}
                  · {t("decks.banlistAlert.issues", { count: deck.issues.length })}
                </span>
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {job.status === "CANCELLED" && (
        <p className="text-caption text-fg-secondary">
          {job.kind === "DATABASE" ? t("data.cancelledNote") : t("data.pricesCancelledNote")}
        </p>
      )}
    </article>
  );
}

const STAGE_TONE = {
  RUNNING: "primary",
  COMPLETED: "success",
  FAILED: "error",
  CANCELLED: "warning",
  PENDING: "neutral",
  SKIPPED: "neutral",
} as const;
const STAGE_ICON = {
  RUNNING: Loader2,
  COMPLETED: CircleCheck,
  FAILED: CircleX,
  CANCELLED: CircleSlash,
  PENDING: Clock,
  SKIPPED: CircleSlash,
} as const;
const STAGE_COLOR = {
  RUNNING: "text-primary-text animate-spin",
  COMPLETED: "text-success",
  FAILED: "text-error",
  CANCELLED: "text-warning",
  PENDING: "text-fg-secondary",
  SKIPPED: "text-fg-secondary",
} as const;

function StageRow({ stage }: { stage: StageProgress }) {
  const { t } = useTranslation();
  const format = useFormat();
  const label = t(`data.stages.${stage.stage}`);
  const Icon = STAGE_ICON[stage.status];
  const counts = [
    stage.total > 0 && stage.status === "RUNNING"
      ? `${format.number(stage.done)} / ${format.number(stage.total)}`
      : null,
    ...Object.entries(stage.counts).map(([key, value]) => {
      const formatted = format.number(value);
      return t(`data.counts.${key}`, { count: value, formatted, defaultValue: `${formatted} ${key}` });
    }),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="grid grid-cols-[1rem_9rem_1fr_auto] items-center gap-3 py-2.5">
      <Icon aria-hidden className={cn("size-4", STAGE_COLOR[stage.status])} />
      <span className="text-body-strong">{label}</span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-caption text-fg-secondary tabular-nums">{counts}</span>
        {stage.status === "RUNNING" && stage.total > 0 && (
          <Progress value={(stage.done / stage.total) * 100} label={label} />
        )}
      </span>
      <span
        className={cn("text-caption font-semibold", STAGE_COLOR[stage.status].replace("animate-spin", ""))}
      >
        {stage.status === "SKIPPED" ? t("data.notRun") : t(`data.status.${stage.status}`)}
      </span>
    </li>
  );
}
