import { Hand, Plus, Trash2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import type { Frame, HandBound, HandGroup } from "@/bindings";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Select } from "@/components/ui/select";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { HandDraw } from "@/features/decks/HandDraw";
import {
  allows,
  BOUNDS,
  copiesIn,
  countRange,
  GROUP_NAME_MAX,
  handReport,
  HAND_SIZES,
  MAX_GROUPS,
  readHandSize,
  writeHandSize,
  withBound,
  type HandSize,
} from "@/features/decks/hand";
import { useFormat } from "@/lib/format";

/**
 * « Main de départ »: groups of Main Deck cards the player names, and the odds of opening at
 * least, exactly or at most so many of each, going first (5 cards) or second (6). A card may be in several
 * groups. The groups are part of the deck: each
 * change goes through the editor (undo, unsaved changes, Enregistrer). Below them, hands drawn at
 * random and simulated by the hundred (`HandDraw`).
 */
export function OpeningHand({
  groups,
  onChange,
  main,
  nameOf,
  frameOf,
}: {
  groups: HandGroup[];
  onChange: (groups: HandGroup[]) => void;
  main: readonly number[];
  nameOf: (passcode: number) => string;
  frameOf: (passcode: number) => Frame | null;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const id = useId();
  const [size, setSize] = useState<HandSize>(readHandSize);

  const report = useMemo(() => handReport(size, groups, main), [size, groups, main]);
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
  const change = (index: number, patch: Partial<HandGroup>) =>
    onChange(groups.map((g, i) => (i === index ? { ...g, ...patch } : g)));
  const addGroup = () => onChange([...groups, { name: "", cards: [], bound: "atLeast", count: 1 }]);
  const removeGroup = (index: number) => onChange(groups.filter((_, i) => i !== index));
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
          value={String(size)}
          onValueChange={(value) => {
            const next = Number(value) as HandSize;
            setSize(next);
            writeHandSize(next);
          }}
          options={HAND_SIZES.map((size) => ({
            value: String(size),
            label: t(size === 5 ? "decks.hand.first" : "decks.hand.second"),
          }))}
        />
        {groups.length < MAX_GROUPS && (
          <Button variant="outlined" size="sm" className="ml-auto" onClick={addGroup}>
            <Plus aria-hidden className="size-4" />
            {t("decks.hand.addGroup")}
          </Button>
        )}
      </div>
      {main.length === 0 ? (
        <p className="text-caption text-fg-secondary">{t("decks.hand.emptyMain")}</p>
      ) : (
        groups.length === 0 && <p className="text-caption text-fg-secondary">{t("decks.hand.intro")}</p>
      )}
      {groups.length > 0 && (
        <ul className="flex flex-col gap-2">
          {report.groups.map(({ group, copies, odds: value }, index) => {
            const name = nameOfGroup(group, index);
            return (
              <li
                key={index}
                className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_8rem_4rem_5.5rem_auto] items-center gap-2.5"
              >
                <GroupName
                  // A new value from the editor (undo, another group removed) starts the field over.
                  key={`${index}:${group.name}`}
                  index={index}
                  name={group.name}
                  onCommit={(name) => change(index, { name })}
                />
                <Combobox
                  multiple
                  label={t("decks.hand.cards", { name })}
                  placeholder={t("decks.hand.cardsPlaceholder")}
                  searchPlaceholder={t("decks.hand.cardsSearch")}
                  empty={t("decks.hand.cardsEmpty")}
                  options={options}
                  value={group.cards.map(String)}
                  onChange={(values) => change(index, { cards: values.map(Number) })}
                  disabled={main.length === 0}
                />
                <Select
                  label={t("decks.hand.bound", { name })}
                  value={group.bound}
                  onValueChange={(bound) => change(index, withBound(bound as HandBound, group.count))}
                  options={BOUNDS.map((bound) => ({ value: bound, label: t(`decks.hand.bounds.${bound}`) }))}
                />
                <GroupCount
                  label={t("decks.hand.condition", { name })}
                  bound={group.bound}
                  count={group.count}
                  onCommit={(count) => change(index, { count })}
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
                  onClick={() => removeGroup(index)}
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
      <HandDraw
        main={main}
        groups={groups}
        size={size}
        nameOf={nameOf}
        frameOf={frameOf}
        nameOfGroup={nameOfGroup}
      />
    </section>
  );
}

/** How many of a group's cards its bound names: committed as soon as it is one the bound accepts
 * (the arrows step through them); a value out of range is shown as such and put back when the
 * field is left. */
function GroupCount({
  label,
  bound,
  count,
  onCommit,
}: {
  label: string;
  bound: HandBound;
  count: number;
  onCommit: (count: number) => void;
}) {
  const [text, setText] = useState(String(count));
  const [shown, setShown] = useState(count);
  // A new value from the editor (undo, another bound) replaces what is typed.
  if (shown !== count) {
    setShown(count);
    setText(String(count));
  }
  const { min, max } = countRange(bound);
  const valid = text !== "" && allows(bound, Number(text));
  return (
    <Input
      type="number"
      aria-label={label}
      aria-invalid={!valid}
      min={min}
      max={max}
      step={1}
      value={text}
      className="font-mono tabular-nums"
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        if (next !== "" && allows(bound, Number(next)) && Number(next) !== count) onCommit(Number(next));
      }}
      onBlur={() => setText(String(count))}
    />
  );
}

/** A group's name: typed freely, given to the editor on Enter or when the field is left (one undo
 * step for the whole name); Escape puts the saved one back. */
function GroupName({
  index,
  name,
  onCommit,
}: {
  index: number;
  name: string;
  onCommit: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(name);
  const commit = () => {
    if (value !== name) onCommit(value);
  };
  return (
    <Input
      aria-label={t("decks.hand.groupName", { n: index + 1 })}
      placeholder={t("decks.hand.defaultName", { n: index + 1 })}
      maxLength={GROUP_NAME_MAX}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          e.stopPropagation();
          setValue(name);
        }
      }}
    />
  );
}
