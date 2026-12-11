import { Hand, Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Select } from "@/components/ui/select";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import {
  copiesIn,
  handReport,
  HAND_SIZES,
  MAX_GROUPS,
  MAX_MIN,
  readSetup,
  writeSetup,
  type HandGroup,
  type HandSetup,
  type HandSize,
} from "@/features/decks/hand";
import { useFormat } from "@/lib/format";

const MINS = Array.from({ length: MAX_MIN }, (_, i) => String(i + 1));

/**
 * « Main de départ »: groups of Main Deck cards the player names, and the odds of opening at
 * least so many of each, going first (5 cards) or second (6). Kept by deck in this window.
 */
export function OpeningHand({
  deckId,
  main,
  nameOf,
}: {
  deckId: string | null;
  main: readonly number[];
  nameOf: (passcode: number) => string;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const id = useId();
  const [setup, setSetup] = useState<HandSetup>(() => readSetup(deckId));
  useEffect(() => writeSetup(deckId, setup), [deckId, setup]);

  const report = useMemo(() => handReport(setup, main), [setup, main]);
  const counts = useMemo(() => copiesIn(main), [main]);
  // The Main Deck's cards, once each, in the order they show.
  const options = useMemo(
    () =>
      [...counts.keys()].map((passcode) => ({
        value: String(passcode),
        label: nameOf(passcode),
        hint: `×${counts.get(passcode)}`,
      })),
    [counts, nameOf],
  );

  const nameOfGroup = (group: HandGroup, index: number) =>
    group.name.trim() || t("decks.hand.defaultName", { n: index + 1 });
  const change = (groupId: string, patch: Partial<HandGroup>) =>
    setSetup((s) => ({ ...s, groups: s.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)) }));
  const addGroup = () =>
    setSetup((s) => ({
      ...s,
      groups: [...s.groups, { id: crypto.randomUUID(), name: "", cards: [], min: 1 }],
    }));
  const removeGroup = (groupId: string) =>
    setSetup((s) => ({ ...s, groups: s.groups.filter((g) => g.id !== groupId) }));
  const odds = (value: number | null) => (value == null ? "—" : format.percent(value));

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3 rounded-lg border border-border bg-paper px-4 pt-3.5 pb-4"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Hand aria-hidden className="size-5 text-fg-secondary" />
        <h3 id={`${id}-title`} className="font-display text-h3 whitespace-nowrap">
          {t("decks.hand.title")}
        </h3>
        <SegmentedGroup
          label={t("decks.hand.sizeLabel")}
          size="sm"
          value={String(setup.size)}
          onValueChange={(value) => setSetup((s) => ({ ...s, size: Number(value) as HandSize }))}
          options={HAND_SIZES.map((size) => ({
            value: String(size),
            label: t(size === 5 ? "decks.hand.first" : "decks.hand.second"),
          }))}
        />
        {setup.groups.length < MAX_GROUPS && (
          <Button variant="outlined" size="sm" className="ml-auto" onClick={addGroup}>
            <Plus aria-hidden className="size-4" />
            {t("decks.hand.addGroup")}
          </Button>
        )}
      </div>
      {main.length === 0 ? (
        <p className="text-caption text-fg-secondary">{t("decks.hand.emptyMain")}</p>
      ) : (
        setup.groups.length === 0 && <p className="text-caption text-fg-secondary">{t("decks.hand.intro")}</p>
      )}
      {setup.groups.length > 0 && (
        <ul className="flex flex-col gap-2">
          {report.groups.map(({ group, copies, odds: value }, index) => {
            const name = nameOfGroup(group, index);
            // A card belongs to one group: the others' cards are not offered.
            const taken = new Set(setup.groups.filter((g) => g.id !== group.id).flatMap((g) => g.cards));
            return (
              <li
                key={group.id}
                className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_7.5rem_5.5rem_auto] items-center gap-2.5"
              >
                <Input
                  aria-label={t("decks.hand.groupName", { n: index + 1 })}
                  placeholder={t("decks.hand.defaultName", { n: index + 1 })}
                  maxLength={40}
                  value={group.name}
                  onChange={(e) => change(group.id, { name: e.target.value })}
                />
                <Combobox
                  multiple
                  label={t("decks.hand.cards", { name })}
                  placeholder={t("decks.hand.cardsPlaceholder")}
                  searchPlaceholder={t("decks.hand.cardsSearch")}
                  empty={t("decks.hand.cardsEmpty")}
                  options={options.filter((o) => !taken.has(Number(o.value)))}
                  value={group.cards.map(String)}
                  onChange={(values) => change(group.id, { cards: values.map(Number) })}
                  disabled={main.length === 0}
                />
                <Select
                  label={t("decks.hand.min", { name })}
                  value={String(group.min)}
                  onValueChange={(value) => change(group.id, { min: Number(value) })}
                  options={MINS.map((value) => ({
                    value,
                    label: t("decks.hand.minOption", { count: Number(value) }),
                  }))}
                />
                <p className="flex flex-col items-end leading-tight">
                  <span className="sr-only">{t("decks.hand.oddsOf", { name })}</span>
                  <span className="font-display text-stat-sm tabular-nums">{odds(value)}</span>
                  <span className="text-caption whitespace-nowrap text-fg-secondary tabular-nums">
                    {t("decks.hand.copies", { count: copies, deck: report.deckSize })}
                  </span>
                </p>
                <IconButton
                  size="sm"
                  label={t("decks.hand.removeGroup", { name })}
                  onClick={() => removeGroup(group.id)}
                >
                  <Trash2 aria-hidden className="size-4" />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
      {report.together != null && (
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <div className="flex flex-col">
            <span className="text-body-strong">{t("decks.hand.together")}</span>
            <span className="text-caption text-fg-secondary">{t("decks.hand.togetherHint")}</span>
          </div>
          <span className="font-display text-stat-sm text-accent-text tabular-nums">
            {odds(report.together)}
          </span>
        </div>
      )}
    </section>
  );
}
