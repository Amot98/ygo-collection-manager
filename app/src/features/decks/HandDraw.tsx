import { CircleCheck, CircleX, Plus, Shuffle } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Frame, HandGroup } from "@/bindings";
import { CardThumb } from "@/components/domain/CardThumb";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import {
  conditionLabel,
  DRAW_SIZE,
  handGroupsIn,
  shuffle,
  SIMULATION_COUNTS,
  simulateHands,
  simulationReport,
  type HandSize,
  type Simulation,
  type SimulationCount,
} from "@/features/decks/hand";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

/** The Main Deck as a set of copies, whatever its order: a draw or a simulation made from
 * another Main Deck is not shown. */
const keyOf = (main: readonly number[]) => [...main].sort((a, b) => a - b).join(",");

/**
 * Below the odds of « Main de départ »: a hand drawn at random (5 cards, one more going second),
 * and many hands simulated at once with what they held, card by card and group by group, beside
 * the exact odds. Nothing here is saved: a new draw is one click away.
 */
export function HandDraw({
  main,
  groups,
  size,
  nameOf,
  frameOf,
  nameOfGroup,
}: {
  main: readonly number[];
  groups: HandGroup[];
  size: HandSize;
  nameOf: (passcode: number) => string;
  frameOf: (passcode: number) => Frame | null;
  nameOfGroup: (group: HandGroup, index: number) => string;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const id = useId();
  const mainKey = useMemo(() => keyOf(main), [main]);
  const [draw, setDraw] = useState<{ key: string; deck: number[]; drawn: number } | null>(null);
  const [count, setCount] = useState<SimulationCount>(1000);
  const [simulation, setSimulation] = useState<(Simulation & { key: string }) | null>(null);

  const current = draw?.key === mainKey ? draw : null;
  const hand = current ? current.deck.slice(0, current.drawn) : [];
  const simulated = simulation?.key === mainKey ? simulation : null;
  const report = useMemo(
    () => (simulated ? simulationReport(simulated, groups, main) : null),
    [simulated, groups, main],
  );
  const empty = main.length === 0;
  const canDrawOne = current != null && current.drawn === DRAW_SIZE && current.deck.length > DRAW_SIZE;
  const odds = (value: number | null) => (value == null ? "—" : format.percent(value));

  return (
    <>
      <div className="flex flex-col gap-3 border-t border-border pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <h4 id={`${id}-draw`} className="mr-auto text-body-strong">
            {t("decks.hand.drawTitle")}
          </h4>
          <Button
            variant="outlined"
            size="sm"
            disabled={empty}
            onClick={() =>
              setDraw({ key: mainKey, deck: shuffle(main), drawn: Math.min(DRAW_SIZE, main.length) })
            }
          >
            <Shuffle aria-hidden className="size-4" />
            {t(current ? "decks.hand.redraw" : "decks.hand.draw")}
          </Button>
          <Button
            variant="outlined"
            size="sm"
            disabled={!canDrawOne}
            onClick={() => current && setDraw({ ...current, drawn: DRAW_SIZE + 1 })}
          >
            <Plus aria-hidden className="size-4" />
            {t("decks.hand.drawOne")}
          </Button>
        </div>
        {current ? (
          <>
            <ol aria-labelledby={`${id}-draw`} className="flex flex-wrap gap-2.5">
              {hand.map((passcode, index) => {
                const name = nameOf(passcode);
                return (
                  <li key={index} className="flex w-23 flex-col gap-1">
                    <CardThumb passcode={passcode} name={name} frame={frameOf(passcode)} size="md" zoom />
                    <span className="truncate text-caption" title={name}>
                      {index >= DRAW_SIZE && (
                        <span className="text-accent-text">{t("decks.hand.drawnCard")} · </span>
                      )}
                      {name}
                    </span>
                  </li>
                );
              })}
            </ol>
            {groups.length > 0 && (
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption">
                {handGroupsIn(hand, groups).map(({ group, drawn, met }, index) => {
                  const Icon = met ? CircleCheck : CircleX;
                  return (
                    <li key={index} className="inline-flex items-center gap-1.5">
                      <Icon
                        aria-hidden
                        className={cn("size-4", met ? "text-success" : "text-fg-secondary")}
                      />
                      <span>
                        {t(`decks.hand.${met ? "groupMet" : "groupMissed"}.${group.bound}`, {
                          name: nameOfGroup(group, index),
                          drawn,
                          condition: conditionLabel(t, group),
                        })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : (
          !empty && <p className="text-caption text-fg-secondary">{t("decks.hand.drawIntro")}</p>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="mr-auto text-body-strong">{t("decks.hand.simulateTitle")}</h4>
          <Select
            className="h-control-sm w-36"
            label={t("decks.hand.simulateCount")}
            value={String(count)}
            onValueChange={(value) => setCount(Number(value) as SimulationCount)}
            options={SIMULATION_COUNTS.map((value) => ({
              value: String(value),
              label: t("decks.hand.simulateOption", { formatted: format.number(value) }),
            }))}
            disabled={empty}
          />
          <Button
            variant="outlined"
            size="sm"
            disabled={empty}
            onClick={() => setSimulation({ key: mainKey, ...simulateHands(main, size, count) })}
          >
            {t("decks.hand.simulate")}
          </Button>
        </div>
        {report ? (
          <>
            <p className="text-caption text-fg-secondary" aria-live="polite">
              {t("decks.hand.simulated", {
                formatted: format.number(report.count),
                size: report.size,
              })}
            </p>
            {report.groups.length > 0 && (
              <StatsTable
                caption={t("decks.hand.byGroup")}
                head={t("decks.hand.group")}
                rows={[
                  ...report.groups.map(({ group, copies, simulated, exact }, index) => ({
                    key: `g${index}`,
                    name: nameOfGroup(group, index),
                    detail: conditionLabel(t, group),
                    copies,
                    simulated,
                    exact,
                  })),
                  ...(report.together
                    ? [
                        {
                          key: "together",
                          name: t("decks.hand.together"),
                          detail: null,
                          copies: null,
                          ...report.together,
                        },
                      ]
                    : []),
                ]}
                odds={odds}
              />
            )}
            <StatsTable
              caption={t("decks.hand.byCard")}
              head={t("decks.hand.card")}
              rows={report.cards.map(({ passcode, copies, simulated, exact }) => ({
                key: String(passcode),
                name: nameOf(passcode),
                detail: null,
                copies,
                simulated,
                exact,
              }))}
              odds={odds}
            />
          </>
        ) : (
          !empty && <p className="text-caption text-fg-secondary">{t("decks.hand.simulateIntro")}</p>
        )}
      </div>
    </>
  );
}

function StatsTable({
  caption,
  head,
  rows,
  odds,
}: {
  caption: string;
  head: string;
  rows: {
    key: string;
    name: string;
    detail: string | null;
    copies: number | null;
    simulated: number;
    exact: number | null;
  }[];
  odds: (value: number | null) => string;
}) {
  const { t } = useTranslation();
  return (
    <table className="w-full table-fixed text-body">
      <caption className="pb-1 text-left text-overline text-fg-secondary uppercase">{caption}</caption>
      <thead className="text-left text-caption text-fg-secondary">
        <tr>
          <th className="py-1 font-semibold">{head}</th>
          <th className="w-20 py-1 text-right font-semibold">{t("decks.hand.copiesHead")}</th>
          <th className="w-24 py-1 text-right font-semibold">{t("decks.hand.simulatedHead")}</th>
          <th className="w-24 py-1 text-right font-semibold">{t("decks.hand.exactHead")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-t border-border">
            <td className="truncate py-1.5">
              {row.name}
              {row.detail && <span className="text-caption text-fg-secondary"> · {row.detail}</span>}
            </td>
            <td className="py-1.5 text-right text-fg-secondary tabular-nums">{row.copies ?? "—"}</td>
            <td className="py-1.5 text-right text-body-strong tabular-nums">{odds(row.simulated)}</td>
            <td className="py-1.5 text-right text-fg-secondary tabular-nums">{odds(row.exact)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
