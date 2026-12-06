import {
  CircleCheck,
  CircleSlash,
  CircleX,
  Clock,
  Download,
  ExternalLink,
  Info,
  Loader2,
  RotateCcw,
  Square,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  ImportJob_Serialize as ImportJob,
  ImportScope,
  ImportStatus,
  PriceFileInfo_Serialize as PriceFileInfo,
  PriceFileKind,
  StageProgress_Serialize as StageProgress,
} from "@/bindings";
import {
  isRunning,
  useCancelImport,
  useCatalogueStatus,
  useImportJobs,
  useImportPrices,
  useInspectPriceFile,
  useStartCatalogueImport,
} from "@/api/queries";
import { StatCard } from "@/components/domain/layout";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input } from "@/components/ui/field";
import { Alert, Progress } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { cn } from "@/lib/cn";
import { openExternal } from "@/lib/external";
import { pickFileToOpen } from "@/lib/files";
import { jobPercent } from "@/features/settings/progress";
import { useFormat } from "@/lib/format";

/** Paramètres › Données: what the catalogue holds, imports, and their tasks. */
export function DataSettings() {
  return (
    <div className="flex flex-col gap-6">
      <CatalogueStats />
      <CatalogueImport />
      <PriceImport />
      <Jobs />
    </div>
  );
}

function CatalogueStats() {
  const { t } = useTranslation();
  const format = useFormat();
  const status = useCatalogueStatus().data;
  const dash = t("common.none");
  return (
    <section aria-label={t("data.stats")} className="grid grid-cols-3 gap-4">
      <StatCard label={t("data.sets")} value={status ? format.number(status.sets) : dash} />
      <StatCard label={t("data.cards")} value={status ? format.number(status.cards) : dash} />
      <StatCard
        label={t("data.lastImport")}
        value={status?.lastFullImportAt ? format.date(status.lastFullImportAt) : t("data.never")}
        hint={
          status?.lastFullImportDurationMs != null
            ? t("data.duration", { value: format.duration(status.lastFullImportDurationMs) })
            : undefined
        }
      />
    </section>
  );
}

function CatalogueImport() {
  const { t } = useTranslation();
  const jobs = useImportJobs();
  const start = useStartCatalogueImport();
  const [scope, setScope] = useState<ImportScope>("CATALOGUE");
  const [setCode, setSetCode] = useState("");
  const [passcode, setPasscode] = useState("");
  const [force, setForce] = useState(false);
  const running = Boolean(jobs.data?.some((j) => j.kind === "CATALOGUE" && isRunning(j)));
  const setInvalid = scope === "SET" && !/^[A-Za-z0-9]{2,8}$/.test(setCode.trim());
  const passcodeInvalid = scope === "CARD" && !/^\d{1,10}$/.test(passcode.trim());

  return (
    <section
      aria-labelledby="catalogue-import"
      className="flex flex-col gap-4 rounded-md border border-border bg-paper p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 id="catalogue-import" className="text-h3 font-semibold">
          {t("data.catalogueTitle")}
        </h2>
        <p className="text-caption text-fg-secondary">{t("data.catalogueSources")}</p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-body-strong">{t("data.scope")}</span>
          <SegmentedGroup<ImportScope>
            label={t("data.scope")}
            value={scope}
            onValueChange={setScope}
            options={(["CATALOGUE", "SET", "CARD", "BANLIST"] as const).map((s) => ({
              value: s,
              label: t(`data.scopes.${s}`),
            }))}
          />
        </div>
        {scope === "SET" && (
          <Field label={t("data.setCode")} required>
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={setCode}
                maxLength={8}
                className="w-36 font-mono uppercase"
                onChange={(e) => setSetCode(e.target.value)}
              />
            )}
          </Field>
        )}
        {scope === "CARD" && (
          <Field label={t("data.passcode")} required>
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={passcode}
                inputMode="numeric"
                className="w-40 font-mono"
                onChange={(e) => setPasscode(e.target.value)}
              />
            )}
          </Field>
        )}
      </div>
      {(scope === "SET" || scope === "CARD") && (
        <label className="flex items-start gap-2">
          <Checkbox
            checked={force}
            onCheckedChange={(checked) => setForce(checked === true)}
            className="mt-0.5"
          />
          <span className="flex flex-col">
            <span className="text-body-strong">{t("data.force")}</span>
            <span className="text-caption text-fg-secondary">{t("data.forceHint")}</span>
          </span>
        </label>
      )}
      <div>
        <Button
          loading={start.isPending}
          disabled={running || setInvalid || passcodeInvalid}
          onClick={() =>
            start.mutate({
              scope,
              setCode: scope === "SET" ? setCode.trim().toUpperCase() : null,
              passcode: scope === "CARD" ? Number(passcode.trim()) : null,
              force: (scope === "SET" || scope === "CARD") && force,
            })
          }
        >
          <Download aria-hidden className="size-4" />
          {running ? t("data.running") : t("data.start")}
        </Button>
      </div>
    </section>
  );
}

type Slot = "priceGuide" | "singles" | "nonSingles";
const SLOT_KIND: Record<Slot, PriceFileKind> = {
  priceGuide: "PRICE_GUIDE",
  singles: "SINGLES",
  nonSingles: "NON_SINGLES",
};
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
type SlotState = { path: string; info: PriceFileInfo | null; error: string | null };

function PriceImport() {
  const { t } = useTranslation();
  const jobs = useImportJobs();
  const inspect = useInspectPriceFile();
  const importPrices = useImportPrices();
  const [slots, setSlots] = useState<Partial<Record<Slot, SlotState>>>({});
  const running = Boolean(jobs.data?.some((j) => j.kind === "PRICES" && isRunning(j)));
  const ready = (Object.keys(SLOT_KIND) as Slot[]).every((slot) => slots[slot]?.info && !slots[slot]?.error);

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
      className="flex flex-col gap-4 rounded-md border border-border bg-paper p-5"
    >
      <h2 id="price-import" className="text-h3 font-semibold">
        {t("data.pricesTitle")}
      </h2>
      <Alert
        tone="info"
        icon={<Info aria-hidden className="size-4 text-info" />}
        title={t("data.pricesWhere")}
      >
        {t("data.pricesWhereBody")}
      </Alert>
      <div className="flex flex-col gap-2">
        {(Object.keys(SLOT_KIND) as Slot[]).map((slot) => (
          <PriceSlot key={slot} slot={slot} state={slots[slot]} onChoose={() => void choose(slot)} />
        ))}
      </div>
      <div>
        <Button
          disabled={!ready || running}
          loading={importPrices.isPending}
          onClick={() =>
            importPrices.mutate({
              priceGuidePath: slots.priceGuide?.path ?? "",
              singlesPath: slots.singles?.path ?? "",
              nonSinglesPath: slots.nonSingles?.path ?? "",
            })
          }
        >
          <Download aria-hidden className="size-4" />
          {running ? t("data.running") : t("data.importPrices")}
        </Button>
      </div>
    </section>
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
  const name = state?.path.split(/[\\/]/).pop();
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
  const restart = useStartCatalogueImport();
  const running = isRunning(job);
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
          {running && job.kind === "CATALOGUE" && (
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
          {!running &&
            job.kind === "CATALOGUE" &&
            job.scope &&
            (job.status === "FAILED" || job.status === "CANCELLED") && (
              <Button
                size="sm"
                variant="outlined"
                loading={restart.isPending}
                onClick={() =>
                  restart.mutate({
                    scope: job.scope ?? "CATALOGUE",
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
      {job.status === "CANCELLED" && (
        <p className="text-caption text-fg-secondary">
          {job.kind === "CATALOGUE" ? t("data.cancelledNote") : t("data.pricesCancelledNote")}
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
    ...Object.entries(stage.counts).map(
      ([key, value]) => `${format.number(value)} ${t(`data.counts.${key}`, { defaultValue: key })}`,
    ),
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
