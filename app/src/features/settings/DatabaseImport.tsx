import * as PopoverPrimitive from "@radix-ui/react-popover";
import * as RadioGroup from "@radix-ui/react-radio-group";
import { Command } from "cmdk";
import {
  CircleCheck,
  Clock,
  Download,
  Globe,
  Image as ImageIcon,
  Info,
  Layers,
  LayoutGrid,
  Minus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type {
  CardLanguage,
  ImportJob_Serialize as ImportJob,
  ImportScope,
  SetSummary_Serialize as SetSummary,
} from "@/bindings";
import {
  isRunning,
  useCard,
  useCatalogueSearch,
  useCatalogueStatus,
  useImportJobs,
  useSets,
  useSettings,
  useStartCatalogueImport,
} from "@/api/queries";
import { BanlistIndicator, OwnershipBadge } from "@/components/domain/chips";
import { CardThumb } from "@/components/domain/CardThumb";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/misc";
import { toCatalogueQuery } from "@/features/database/search";
import { cn } from "@/lib/cn";
import { useFormat } from "@/lib/format";

const SCOPES = ["CATALOGUE", "SET", "CARD", "BANLIST"] as const;
const SCOPE_ICON: Record<ImportScope, LucideIcon> = {
  CATALOGUE: LayoutGrid,
  SET: Layers,
  CARD: ImageIcon,
  BANLIST: Shield,
};
const SET_CODE = /^[A-Za-z0-9]{2,8}$/;

/**
 * Paramètres › Données › Import de la Database: what to import (a radio card per scope), the
 * scope's input, what the import will do, and the button naming exactly what it starts.
 */
export function DatabaseImport() {
  const { t } = useTranslation();
  const format = useFormat();
  const status = useCatalogueStatus().data;
  const jobs = useImportJobs().data ?? [];
  const start = useStartCatalogueImport();
  const lang: CardLanguage = useSettings().data?.cardLanguage ?? "fr";
  const sets = useSets().data ?? [];

  const [scope, setScope] = useState<ImportScope>("CATALOGUE");
  const [setCode, setSetCode] = useState("");
  const [passcode, setPasscode] = useState("");
  const [force, setForce] = useState(false);

  const running = jobs.some((j) => j.kind === "CATALOGUE" && isRunning(j));
  const code = setCode.trim().toUpperCase();
  const setValid = SET_CODE.test(code);
  const knownSet = sets.find((s) => s.code.toUpperCase() === code) ?? null;

  const digits = passcode.trim();
  const passcodeError = !digits
    ? null
    : /\D/.test(digits)
      ? t("data.database.card.digits")
      : digits.length !== 8
        ? t("data.database.card.length", { count: digits.length })
        : null;
  const passcodeNumber = digits && !passcodeError ? Number(digits) : null;
  const card = useCard(scope === "CARD" ? passcodeNumber : null, lang);
  const knownCard = scope === "CARD" && passcodeNumber != null ? (card.data ?? null) : null;

  const banlistDate = lastBanlistDate(status?.lastFullImportAt ?? null, jobs);
  const missing =
    scope === "SET" && !setValid
      ? t("data.database.needSet")
      : scope === "CARD" && passcodeNumber == null
        ? t("data.database.needPasscode")
        : null;
  const scoped = scope === "SET" || scope === "CARD";

  const label = running
    ? t("data.running")
    : scope === "SET"
      ? setValid
        ? t("data.database.start.SET", { code })
        : t("data.database.startSet")
      : scope === "CARD" && knownCard
        ? t("data.database.updateCard", { name: knownCard.card.name })
        : t(`data.database.start.${scope}`);
  const ButtonIcon = scope === "BANLIST" || (scope === "CARD" && knownCard) ? RefreshCw : Download;

  const meta: Record<ImportScope, string> = {
    CATALOGUE: [
      status?.lastFullImportDurationMs != null
        ? t("data.database.timing.CATALOGUE", {
            minutes: Math.max(1, Math.round(status.lastFullImportDurationMs / 60_000)),
          })
        : t("data.database.firstTime"),
      status?.lastFullImportAt && t("data.database.last", { date: format.date(status.lastFullImportAt) }),
    ]
      .filter(Boolean)
      .join(" · "),
    SET: t("data.database.timing.SET"),
    CARD: t("data.database.timing.CARD"),
    BANLIST: [t("data.database.timing.BANLIST"), banlistDate && format.date(banlistDate)]
      .filter(Boolean)
      .join(" · "),
  };

  return (
    <section
      aria-labelledby="database-import"
      className="flex flex-col rounded-md border border-border bg-paper"
    >
      <div className="flex flex-col gap-4 p-5">
        <header className="flex flex-wrap items-start gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="database-import" className="text-h3 font-semibold">
              {t("data.database.title")}
            </h2>
            <p className="text-caption text-fg-secondary">{t("data.database.subtitle")}</p>
          </div>
          <div className="ml-auto flex flex-col items-end gap-1.5">
            {status?.lastFullImportAt ? (
              <span className="inline-flex h-6 items-center gap-1 rounded-full border border-success/45 bg-success/12 px-2 text-caption font-semibold text-success">
                <CircleCheck aria-hidden className="size-3.5" />
                {t("data.database.upToDate", { date: format.date(status.lastFullImportAt) })}
              </span>
            ) : (
              <span className="inline-flex h-6 items-center gap-1 rounded-full border border-warning/45 bg-warning/12 px-2 text-caption font-semibold text-warning">
                <TriangleAlert aria-hidden className="size-3.5" />
                {t("data.database.neverImported")}
              </span>
            )}
            {status && (
              <span className="font-mono text-code text-fg-secondary tabular-nums">
                {t("data.database.contents", {
                  sets: format.number(status.sets),
                  cards: format.number(status.cards),
                })}
              </span>
            )}
          </div>
        </header>

        <div className="flex flex-col gap-2">
          <span id="database-import-scope" className="text-caption font-semibold">
            {t("data.database.question")}
          </span>
          <RadioGroup.Root
            aria-labelledby="database-import-scope"
            value={scope}
            onValueChange={(value) => setScope(value as ImportScope)}
            className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          >
            {SCOPES.map((s) => (
              <ScopeChoice key={s} scope={s} meta={meta[s]} />
            ))}
          </RadioGroup.Root>
        </div>

        <div className="grid gap-6 rounded-md border border-border bg-surface p-4 md:grid-cols-2">
          {scope === "CATALOGUE" && (
            <>
              <Outcomes title={t("data.database.whatHappens")}>
                <Outcome icon={CircleCheck}>{t("data.database.all.sets")}</Outcome>
                <Outcome icon={CircleCheck}>{t("data.database.all.translations")}</Outcome>
                <Outcome icon={CircleCheck}>{t("data.database.all.banlist")}</Outcome>
              </Outcomes>
              <Outcomes title={t("data.database.goodToKnow")}>
                <Outcome icon={Minus}>{t("data.database.all.resumes")}</Outcome>
                <Outcome icon={ShieldCheck}>{t("data.database.all.keepUsing")}</Outcome>
              </Outcomes>
            </>
          )}

          {scope === "SET" && (
            <>
              <div className="flex flex-col gap-3">
                <SetCodeField value={setCode} onChange={setSetCode} sets={sets} />
                <ForceOption checked={force} onChange={setForce} hint={t("data.database.set.forceHint")} />
              </div>
              <Outcomes title={t("data.database.whatHappens")}>
                <Outcome icon={CircleCheck}>
                  {!setValid ? (
                    t("data.database.set.whatNone")
                  ) : (
                    <>
                      {t("data.database.set.what")}{" "}
                      <strong className="font-semibold">
                        {knownSet ? `${knownSet.code} · ${knownSet.name}` : code}
                      </strong>{" "}
                      {knownSet
                        ? t("data.database.set.whatCount", { count: knownSet.totalCards })
                        : t("data.database.set.online")}
                    </>
                  )}
                </Outcome>
                <Outcome icon={CircleCheck}>{t("data.database.set.translations")}</Outcome>
                {force ? (
                  <Outcome icon={RefreshCw} tone="warning">
                    {t("data.database.forced")}
                  </Outcome>
                ) : (
                  <Outcome icon={Minus}>{t("data.database.keep")}</Outcome>
                )}
                <Outcome icon={ShieldCheck}>{t("data.database.collectionSafe")}</Outcome>
              </Outcomes>
            </>
          )}

          {scope === "CARD" && (
            <>
              <div className="flex flex-col gap-3">
                <Field label={t("data.database.card.label")} required error={passcodeError}>
                  {({ id, describedBy, invalid }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      aria-invalid={invalid}
                      value={passcode}
                      inputMode="numeric"
                      maxLength={10}
                      className="font-mono tabular-nums"
                      onChange={(e) => setPasscode(e.target.value)}
                    />
                  )}
                </Field>
                {passcodeNumber == null ? (
                  <PasscodeTip />
                ) : card.isPending ? (
                  <Skeleton className="h-16 rounded-md" />
                ) : knownCard ? (
                  <div className="flex items-center gap-3 rounded-md border border-border bg-paper p-3">
                    <CardThumb
                      passcode={knownCard.card.passcode}
                      name={knownCard.card.name}
                      frame={knownCard.card.frame}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-body-strong">{knownCard.card.name}</span>
                      <span className="text-caption text-fg-secondary">
                        {t("data.database.card.known", { count: knownCard.printings.length })} ·{" "}
                        {force ? t("data.database.card.willUpdate") : t("data.database.card.willComplete")}
                      </span>
                    </span>
                    {knownCard.ownership.totalQuantity > 0 && (
                      <OwnershipBadge owned={knownCard.ownership.totalQuantity} />
                    )}
                  </div>
                ) : (
                  <p className="flex items-center gap-3 rounded-md border border-border bg-paper p-3 text-body">
                    <Globe aria-hidden className="size-4 shrink-0 text-info" />
                    {t("data.database.card.unknown")}
                  </p>
                )}
                <ForceOption checked={force} onChange={setForce} hint={t("data.database.card.forceHint")} />
              </div>
              <Outcomes title={t("data.database.whatHappens")}>
                <Outcome icon={CircleCheck}>{t("data.database.card.what")}</Outcome>
                {force ? (
                  <Outcome icon={RefreshCw} tone="warning">
                    {t("data.database.forced")}
                  </Outcome>
                ) : (
                  <Outcome icon={CircleCheck}>{t("data.database.card.artwork")}</Outcome>
                )}
                <Outcome icon={ShieldCheck}>
                  {knownCard && knownCard.ownership.totalQuantity > 0
                    ? t("data.database.card.owned")
                    : t("data.database.collectionSafe")}
                </Outcome>
              </Outcomes>
            </>
          )}

          {scope === "BANLIST" && (
            <>
              <BanlistNow lang={lang} date={banlistDate} />
              <Outcomes title={t("data.database.whatHappens")}>
                <Outcome icon={CircleCheck}>{t("data.database.banlist.replaces")}</Outcome>
                <Outcome icon={Minus}>{t("data.database.banlist.untouched")}</Outcome>
                <Outcome icon={ShieldCheck}>{t("data.database.banlist.filter")}</Outcome>
              </Outcomes>
            </>
          )}
        </div>
      </div>

      <footer className="flex flex-wrap items-center gap-4 rounded-b-md border-t border-border bg-surface-sunken px-5 py-3">
        <p className="text-caption text-fg-secondary">{t("data.database.sources")}</p>
        <div className="ml-auto flex items-center gap-4">
          {(running || missing) && (
            <span className="flex items-center gap-1.5 text-caption text-fg-secondary">
              <Info aria-hidden className="size-3.5" />
              {running ? t("data.database.busy") : missing}
            </span>
          )}
          <Button
            loading={start.isPending}
            disabled={running || missing != null}
            onClick={() =>
              start.mutate({
                scope,
                setCode: scope === "SET" ? code : null,
                passcode: scope === "CARD" ? passcodeNumber : null,
                force: scoped && force,
              })
            }
          >
            <ButtonIcon aria-hidden className="size-4" />
            {label}
          </Button>
        </div>
      </footer>
    </section>
  );
}

/** The banlist's date: a full import's, or a later banlist-only run's from this session. */
function lastBanlistDate(fullImportAt: string | null, jobs: ImportJob[]): string | null {
  const dates = [
    fullImportAt,
    ...jobs
      .filter((j) => j.kind === "CATALOGUE" && j.scope === "BANLIST" && j.status === "COMPLETED")
      .map((j) => j.finishedAt),
  ].filter((d): d is string => Boolean(d));
  return dates.sort().at(-1) ?? null;
}

function ScopeChoice({ scope, meta }: { scope: ImportScope; meta: string }) {
  const { t } = useTranslation();
  const id = useId();
  const Icon = SCOPE_ICON[scope];
  return (
    <RadioGroup.Item
      value={scope}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      className="group flex flex-col gap-2 rounded-md border border-border bg-surface p-3 text-left transition-colors hover:bg-surface-hover data-[state=checked]:border-border-active data-[state=checked]:bg-primary/8"
    >
      <span className="flex w-full items-center gap-2">
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-sm border border-border bg-surface-sunken text-fg-secondary group-data-[state=checked]:text-primary-text">
          <Icon aria-hidden className="size-4" />
        </span>
        <span id={`${id}-title`} className="flex-1 text-body-strong">
          {t(`data.scopes.${scope}`)}
        </span>
        <span
          aria-hidden
          className="inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-border-active group-data-[state=checked]:border-primary"
        >
          <RadioGroup.Indicator className="size-2 rounded-full bg-primary" />
        </span>
      </span>
      <span id={`${id}-body`} className="text-caption text-fg-secondary">
        {t(`data.database.choices.${scope}`)}
      </span>
      <span className="mt-auto flex items-center gap-1 text-caption text-fg-secondary">
        <Clock aria-hidden className="size-3.5 shrink-0" />
        {meta}
      </span>
    </RadioGroup.Item>
  );
}

function Outcomes({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <h3 id={id} className="text-caption font-semibold">
        {title}
      </h3>
      <ul aria-labelledby={id} className="flex flex-col gap-2">
        {children}
      </ul>
    </div>
  );
}

function Outcome({
  icon: Icon,
  tone = "default",
  children,
}: {
  icon: LucideIcon;
  tone?: "default" | "warning";
  children: ReactNode;
}) {
  const color =
    tone === "warning"
      ? "text-warning"
      : Icon === CircleCheck
        ? "text-success"
        : Icon === ShieldCheck
          ? "text-info"
          : "text-fg-secondary";
  return (
    <li className="flex items-start gap-2 text-body">
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", color)} />
      <span>{children}</span>
    </li>
  );
}

function ForceOption({
  checked,
  onChange,
  hint,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint: string;
}) {
  const { t } = useTranslation();
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors",
        checked ? "border-warning/45 bg-warning/8" : "border-border bg-paper",
      )}
    >
      <Checkbox checked={checked} onCheckedChange={(value) => onChange(value === true)} className="mt-0.5" />
      <span className="flex flex-col gap-0.5">
        <span className="text-body-strong">{t("data.database.force")}</span>
        <span className="text-caption text-fg-secondary">{hint}</span>
      </span>
    </label>
  );
}

/** Where the passcode is printed: a card drawn small, its bottom-left corner marked. */
function PasscodeTip() {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 rounded-md border border-border bg-paper p-3">
      <span
        aria-hidden
        className="relative flex h-11 w-7.5 shrink-0 flex-col gap-0.5 overflow-hidden rounded-xs border border-border bg-frame-effect p-0.5"
      >
        <span className="h-1 rounded-xs bg-paper/60" />
        <span className="flex-1 rounded-xs bg-surface-sunken" />
        <span className="h-2 rounded-xs bg-paper/60" />
        <span className="absolute bottom-0.5 left-0.5 h-1 w-2.5 rounded-xs bg-accent" />
      </span>
      <p className="text-caption text-fg-secondary">{t("data.database.card.where")}</p>
    </div>
  );
}

/** A set code typed freely, with the Database's sets suggested by code or name. */
function SetCodeField({
  value,
  onChange,
  sets,
}: {
  value: string;
  onChange: (code: string) => void;
  sets: SetSummary[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const q = value.trim().toUpperCase();
  const matches = q
    ? sets
        .filter((s) => s.code.toUpperCase().startsWith(q) || s.name.toUpperCase().includes(q))
        .sort(
          (a, b) =>
            Number(!a.code.toUpperCase().startsWith(q)) - Number(!b.code.toUpperCase().startsWith(q)) ||
            a.code.localeCompare(b.code),
        )
        .slice(0, 6)
    : [];
  const invalid = q.length > 0 && !SET_CODE.test(q) && !open;

  return (
    <Field label={t("data.database.set.label")} required error={invalid ? t("data.database.needSet") : null}>
      {({ id, describedBy }) => (
        <PopoverPrimitive.Root open={open && q.length > 0} onOpenChange={setOpen}>
          <Command shouldFilter={false} label={t("data.database.set.label")} className="relative">
            <PopoverPrimitive.Anchor asChild>
              <div className="relative">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-secondary"
                />
                <Command.Input
                  id={id}
                  value={value}
                  onValueChange={(next) => {
                    onChange(next);
                    setOpen(true);
                  }}
                  onFocus={() => setOpen(true)}
                  onBlur={() => setOpen(false)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setOpen(false);
                  }}
                  aria-invalid={invalid}
                  aria-describedby={describedBy}
                  maxLength={8}
                  placeholder={t("data.database.set.placeholder")}
                  className="h-control-md w-full rounded-sm border border-border bg-field pr-3 pl-9 font-mono text-body text-fg uppercase placeholder:font-sans placeholder:text-fg-disabled placeholder:normal-case focus-visible:border-border-active aria-[invalid=true]:border-error"
                />
              </div>
            </PopoverPrimitive.Anchor>
            {/* Kept mounted while closed: the input's aria-controls must name a list that exists. */}
            <PopoverPrimitive.Portal forceMount>
              <PopoverPrimitive.Content
                forceMount
                align="start"
                sideOffset={4}
                onOpenAutoFocus={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                className="z-50 w-[var(--radix-popover-trigger-width)] rounded-md border border-border bg-surface-elevated shadow-e2 data-[state=closed]:hidden"
              >
                <Command.List className="max-h-64 overflow-y-auto p-1">
                  {matches.map((set) => (
                    <Command.Item
                      key={set.code}
                      value={set.code}
                      onSelect={() => {
                        onChange(set.code);
                        setOpen(false);
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-sm px-2 py-1.5 data-[selected=true]:bg-surface-hover"
                    >
                      <span className="w-12 shrink-0 font-mono text-code font-semibold">{set.code}</span>
                      <span className="min-w-0 flex-1 truncate text-body">{set.name}</span>
                      <span className="shrink-0 text-caption text-fg-secondary tabular-nums">
                        {[
                          t("data.database.set.meta", { count: set.totalCards }),
                          set.releaseDate?.slice(0, 4),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </Command.Item>
                  ))}
                </Command.List>
                <p className="flex items-center gap-2 border-t border-border px-3 py-2 text-caption text-fg-secondary">
                  <Globe aria-hidden className="size-3.5 shrink-0" />
                  {t("data.database.set.notListed")}
                </p>
              </PopoverPrimitive.Content>
            </PopoverPrimitive.Portal>
          </Command>
        </PopoverPrimitive.Root>
      )}
    </Field>
  );
}

function BanlistNow({ lang, date }: { lang: CardLanguage; date: string | null }) {
  const { t } = useTranslation();
  const format = useFormat();
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-caption font-semibold">
        {t("data.database.banlist.current")}
        {date && `, ${t("data.database.banlist.importedOn", { date: format.date(date) })}`}
      </h3>
      <ul className="flex flex-col gap-2">
        {[0, 1, 2].map((limit) => (
          <BanlistCount key={limit} limit={limit} lang={lang} />
        ))}
      </ul>
    </div>
  );
}

function BanlistCount({ limit, lang }: { limit: number; lang: CardLanguage }) {
  const { t } = useTranslation();
  const format = useFormat();
  const result = useCatalogueSearch({ ...toCatalogueQuery({ limit: [limit] }, lang), pageSize: 1 });
  return (
    <li className="flex items-center gap-3">
      <span className="w-32">
        <BanlistIndicator limit={limit} />
      </span>
      {result.data ? (
        <span className="font-mono text-code tabular-nums">
          {t("data.database.banlist.count", {
            count: result.data.totalCount,
            formatted: format.number(result.data.totalCount),
          })}
        </span>
      ) : (
        <Skeleton className="h-4 w-16" />
      )}
    </li>
  );
}
