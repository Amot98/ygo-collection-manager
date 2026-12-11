import { Link, useNavigate } from "@tanstack/react-router";
import { ClipboardCopy, FileSpreadsheet, Gem, Heart, Info } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Alert } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { notifyFailure, notifySuccess } from "@/api/notify";
import { useAddWants } from "@/api/queries";
import { missingList } from "@/features/decks/formats";
import type { allocateOwnership, CardMap, DeckLists, genesysReport } from "@/features/decks/rules";
import type { DeckCheck } from "@/features/decks/search";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

/** The ownership check's band: what is missing, how ownership is counted, the shopping list. */
export function OwnershipBand({
  missingCount,
  missingValueCents,
  onCopy,
  onCsv,
  onToWants,
  addingToWants = false,
}: {
  missingCount: number;
  missingValueCents: number;
  onCopy: () => void;
  onCsv: () => void;
  onToWants: () => void;
  addingToWants?: boolean;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  return (
    <Alert
      tone={missingCount > 0 ? "info" : "success"}
      icon={<Info aria-hidden className="size-4 text-info" />}
      title={
        missingCount > 0
          ? t("decks.ownershipCheck.title", { count: missingCount, value: format.money(missingValueCents) })
          : t("decks.ownershipCheck.complete")
      }
    >
      <p>{t("decks.ownershipCheck.body")}</p>
      {missingCount > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="tonal" size="sm" onClick={onToWants} loading={addingToWants}>
            <Heart aria-hidden className="size-4" />
            {t("decks.ownershipCheck.toWants")}
          </Button>
          <Button variant="outlined" size="sm" onClick={onCsv}>
            <FileSpreadsheet aria-hidden className="size-4" />
            {t("decks.ownershipCheck.csv")}
          </Button>
          <Button variant="text" size="sm" onClick={onCopy}>
            <ClipboardCopy aria-hidden className="size-4" />
            {t("decks.ownershipCheck.copy")}
          </Button>
        </div>
      )}
    </Alert>
  );
}

const CAPS = ["100", "50", "200", "other"] as const;

/** The Genesys check's band: playable or not, the cap, the gauge, the costliest and forbidden cards. */
export function GenesysBand({
  report,
  listDate,
  cap,
  onCap,
  nameOf,
}: {
  report: ReturnType<typeof genesysReport>;
  /** `null`: the point list was never imported. */
  listDate: string | null;
  cap: number;
  onCap: (cap: number) => void;
  nameOf: (passcode: number) => string;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const id = useId();
  const preset = CAPS.includes(String(cap) as never) ? (String(cap) as (typeof CAPS)[number]) : "other";
  const [choice, setChoice] = useState<(typeof CAPS)[number]>(preset);
  const [custom, setCustom] = useState(preset === "other" ? String(cap) : "");

  if (!listDate) {
    return (
      <section className="flex flex-wrap items-center gap-4 rounded-md border border-accent/45 bg-accent/7 p-4">
        <span className="flex size-10 items-center justify-center rounded-md bg-accent/12 text-accent-text">
          <Gem aria-hidden className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="text-body-strong">{t("decks.genesysCheck.missingTitle")}</h2>
          <p className="text-caption text-fg-secondary">{t("decks.genesysCheck.missingBody")}</p>
        </div>
        <Link
          to="/settings/$tab"
          params={{ tab: "data" }}
          search={{ scope: "GENESYS" }}
          className="inline-flex h-control-md items-center gap-2 rounded-md bg-primary px-4 text-body-strong text-primary-fg hover:bg-primary/90"
        >
          {t("decks.genesysCheck.missingAction")}
        </Link>
      </section>
    );
  }

  const over = report.points > report.cap;
  const percent =
    report.cap > 0 ? Math.min(100, (report.points / report.cap) * 100) : report.points > 0 ? 100 : 0;
  const forbidden = [...report.forbidden];
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3 rounded-md border border-accent/45 bg-accent/7 p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <Gem aria-hidden className="size-5 text-accent-text" />
        <h2 id={`${id}-title`} className="flex-1 text-body-strong">
          {report.legal ? t("decks.genesysCheck.playable") : t("decks.genesysCheck.notPlayable")}
        </h2>
        <span className="text-caption font-semibold text-fg-secondary">{t("decks.genesysCheck.cap")}</span>
        <SegmentedGroup
          label={t("decks.genesysCheck.capLabel")}
          size="sm"
          value={choice}
          onValueChange={(value) => {
            setChoice(value);
            if (value !== "other") onCap(Number(value));
          }}
          options={CAPS.map((value) => ({
            value,
            label: value === "other" ? t("decks.genesysCheck.capOther") : value,
          }))}
        />
        {choice === "other" && (
          <Input
            aria-label={t("decks.genesysCheck.capLabel")}
            inputMode="numeric"
            value={custom}
            className="h-control-sm w-20 font-mono tabular-nums"
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, "").slice(0, 5);
              setCustom(digits);
              if (digits && Number(digits) <= 10_000) onCap(Number(digits));
            }}
          />
        )}
      </div>
      <p className="text-caption text-fg-secondary">
        {t("decks.genesysCheck.rules")} {t("decks.genesysCheck.listOf", { date: format.date(listDate) })}
      </p>
      <div className="flex items-center gap-3">
        <span
          role="meter"
          aria-label={t("decks.genesysCheck.gauge", { points: report.points, cap: report.cap })}
          aria-valuemin={0}
          aria-valuemax={Math.max(report.cap, report.points)}
          aria-valuenow={report.points}
          className="relative h-2 flex-1 rounded-full bg-surface-hover"
        >
          <span
            className={cn("block h-full rounded-full", over ? "bg-error" : "bg-primary")}
            style={{ width: `${percent}%` }} /* style-check: allow — the value itself */
          />
        </span>
        <span className={cn("font-mono text-body-strong tabular-nums", over && "text-error")}>
          {format.number(report.points)}/{format.number(report.cap)}
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <h3 className="text-caption font-semibold">{t("decks.genesysCheck.top")}</h3>
          {report.top.length === 0 ? (
            <p className="text-caption text-fg-secondary">{t("decks.genesysCheck.none")}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {report.top.map((entry) => (
                <li key={entry.passcode} className="text-body">
                  {t("decks.genesysCheck.topItem", {
                    name: nameOf(entry.passcode),
                    copies: entry.copies,
                    pts: entry.pts,
                  })}
                </li>
              ))}
            </ul>
          )}
        </div>
        {(forbidden.length > 0 || report.copyIssues.length > 0) && (
          <div className="flex flex-col gap-1.5">
            {forbidden.length > 0 && (
              <>
                <h3 className="text-caption font-semibold text-error">{t("decks.genesysCheck.forbidden")}</h3>
                <ul className="flex flex-col gap-1">
                  {forbidden.map(([passcode, copies]) => (
                    <li key={passcode} className="text-body">
                      {t("decks.genesysCheck.forbiddenItem", { name: nameOf(passcode), copies })}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {report.copyIssues.length > 0 && (
              <p className="text-body text-error">
                {t("decks.genesysCheck.copies", { names: report.copyIssues.map(nameOf).join(", ") })}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** The band of the check that is on (none for « Normal »). */
export function DeckChecksBands({
  check,
  lists,
  cards,
  ownership,
  genesys,
  genesysDate,
  cap,
  onCap,
  nameOf,
  onCsv,
}: {
  check: DeckCheck;
  lists: DeckLists;
  cards: CardMap;
  ownership: ReturnType<typeof allocateOwnership>;
  genesys: ReturnType<typeof genesysReport>;
  genesysDate: string | null;
  cap: number;
  onCap: (cap: number) => void;
  nameOf: (passcode: number) => string;
  onCsv: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const addWants = useAddWants();
  // The missing copies of each card, as wants for any printing: a card already wanted keeps the
  // larger quantity, so a second click changes nothing.
  const toWants = () => {
    const wants = [...ownership.missing].map(([passcode, quantity]) => ({
      passcode,
      quantity: Math.min(quantity, 99),
    }));
    if (wants.length === 0) return;
    void addWants
      .mutateAsync(wants)
      .then((result) =>
        notifySuccess(t("wants.toast.deckAdded", { count: wants.length }), {
          description: result.merged > 0 ? t("wants.toast.deckMerged", { count: result.merged }) : undefined,
          action: { label: t("wants.toast.open"), onClick: () => void navigate({ to: "/wants" }) },
        }),
      )
      .catch(() => undefined);
  };
  if (check === "ownership")
    return (
      <OwnershipBand
        onToWants={toWants}
        addingToWants={addWants.isPending}
        missingCount={ownership.missingCount}
        missingValueCents={ownership.missingValueCents}
        onCopy={() =>
          void navigator.clipboard
            .writeText(missingList(lists, cards))
            .then(() => notifySuccess(t("decks.toast.listCopied")))
            .catch(() => notifyFailure(t("errors.INTERNAL")))
        }
        onCsv={onCsv}
      />
    );
  if (check === "genesys")
    return <GenesysBand report={genesys} listDate={genesysDate} cap={cap} onCap={onCap} nameOf={nameOf} />;
  return null;
}
