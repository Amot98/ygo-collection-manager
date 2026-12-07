import * as PopoverPrimitive from "@radix-ui/react-popover";
import {
  Check,
  ChevronDown,
  CircleCheck,
  Copy,
  Download,
  MoreHorizontal,
  Pencil,
  Save,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DeckIssue } from "@/bindings";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Kbd } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { issueText } from "@/features/decks/messages";
import { NAME_MAX } from "@/features/decks/useDeckActions";
import { CHECKS, VIEWS, type DeckCheck, type DeckView } from "@/features/decks/search";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

/**
 * The deck's name (renamed in place), its validity, whether it is saved, its actions, and the
 * check shown on the tiles (Normal, Possession, Genesys).
 */
export function DeckHeader({
  name,
  onRename,
  renaming,
  setRenaming,
  issues,
  nameOf,
  dirty,
  saving,
  onSave,
  savedAt,
  banlistDate,
  isNew,
  onImport,
  onExport,
  onDuplicate,
  onDelete,
  check,
  onCheck,
  view,
  onView,
}: {
  name: string;
  onRename: (name: string) => void;
  renaming: boolean;
  setRenaming: (renaming: boolean) => void;
  issues: DeckIssue[];
  nameOf: (passcode: number) => string;
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  savedAt: string | null;
  banlistDate: string | null;
  isNew: boolean;
  onImport: () => void;
  onExport: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  check: DeckCheck;
  onCheck: (check: DeckCheck) => void;
  view: DeckView;
  onView: (view: DeckView) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {renaming ? (
          <NameEditor
            name={name}
            onDone={(next) => {
              if (next != null) onRename(next);
              setRenaming(false);
            }}
          />
        ) : (
          <>
            <h1 className="min-w-0 truncate font-display text-h1 font-bold">{name}</h1>
            <IconButton label={t("decks.builder.rename")} onClick={() => setRenaming(true)}>
              <Pencil aria-hidden className="size-4" />
            </IconButton>
          </>
        )}
        <Validity issues={issues} nameOf={nameOf} />
        <span role="status" className="inline-flex items-center gap-1.5 text-caption">
          {dirty ? (
            <>
              <span aria-hidden className="size-2 rounded-full bg-accent" />
              <span className="text-accent-text">{t("decks.unsaved")}</span>
            </>
          ) : (
            <>
              <Check aria-hidden className="size-3.5 text-success" />
              <span className="text-fg-secondary">{t("decks.saved")}</span>
            </>
          )}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="text" onClick={onImport}>
            <Upload aria-hidden className="size-4" />
            {t("decks.import")}
          </Button>
          <Button variant="outlined" onClick={onExport}>
            <Download aria-hidden className="size-4" />
            {t("decks.export")}
          </Button>
          <Button variant="outlined" onClick={onDuplicate} disabled={isNew}>
            <Copy aria-hidden className="size-4" />
            {t("decks.duplicate")}
          </Button>
          <Menu>
            <MenuTrigger
              aria-label={t("decks.builder.more")}
              className="inline-flex size-control-md items-center justify-center rounded-md border border-border text-fg-secondary hover:bg-surface-hover hover:text-fg"
            >
              <MoreHorizontal aria-hidden className="size-5" />
            </MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => setRenaming(true)}>{t("decks.rename")}</MenuItem>
              <MenuItem tone="danger" onSelect={onDelete} disabled={isNew}>
                {t("decks.delete")}
              </MenuItem>
            </MenuContent>
          </Menu>
          <Button size="lg" onClick={onSave} loading={saving} disabled={!dirty}>
            <Save aria-hidden className="size-5" />
            {t("decks.builder.save")}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 text-caption text-fg-secondary">
          {[
            t("decks.builder.format"),
            banlistDate && t("decks.builder.banlistOf", { date: format.date(banlistDate) }),
            savedAt
              ? t("decks.builder.modified", { when: format.relative(savedAt) })
              : t("decks.builder.notSavedYet"),
          ]
            .filter(Boolean)
            .join(" · ")}{" "}
          · <Kbd>Ctrl S</Kbd> {t("decks.builder.saveShortcut")}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <SegmentedGroup
            label={t("decks.builder.view")}
            value={view}
            onValueChange={onView}
            options={VIEWS.map((value) => ({ value, label: t(`decks.builder.views.${value}`) }))}
          />
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="text-caption font-semibold text-fg-secondary">{t("decks.builder.check")}</span>
          <SegmentedGroup
            label={t("decks.builder.check")}
            value={check}
            onValueChange={onCheck}
            options={CHECKS.map((value) => ({ value, label: t(`decks.builder.checks.${value}`) }))}
          />
        </span>
      </div>
    </div>
  );
}

/** The name as a field: Entrée keeps it, Échap gives up. */
function NameEditor({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState(name);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const commit = () => onDone(value.trim() ? value.trim() : null);
  return (
    <span className="flex min-w-0 items-center gap-1">
      <input
        ref={input}
        aria-label={t("decks.builder.nameLabel")}
        value={value}
        maxLength={NAME_MAX}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            onDone(null);
          }
        }}
        onBlur={commit}
        className="h-control-lg w-96 max-w-full rounded-md border border-border-active bg-field px-3 font-display text-h2 text-fg"
      />
      <IconButton
        label={t("common.cancel")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onDone(null)}
      >
        <X aria-hidden className="size-4" />
      </IconButton>
    </span>
  );
}

/** « Deck valide », or « n problèmes ▾ » opening the list. */
function Validity({ issues, nameOf }: { issues: DeckIssue[]; nameOf: (passcode: number) => string }) {
  const { t } = useTranslation();
  const chip = "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-caption font-semibold";
  if (issues.length === 0)
    return (
      <span className={cn(chip, "border-success/45 bg-success/12 text-success")}>
        <CircleCheck aria-hidden className="size-3.5" />
        {t("decks.valid")}
      </span>
    );
  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger
        className={cn(chip, "border-error/45 bg-error/12 text-error hover:bg-error/18")}
      >
        {t("decks.issues", { count: issues.length })}
        <ChevronDown aria-hidden className="size-3.5" />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={6}
          aria-label={t("decks.builder.validation")}
          className="z-50 flex w-96 flex-col gap-2 rounded-md border border-border bg-surface-elevated p-3 shadow-e2"
        >
          <h2 className="text-body-strong">{t("decks.builder.validation")}</h2>
          <ul className="flex flex-col gap-1.5">
            {issues.map((issue, i) => (
              <li key={i} className="flex items-start gap-2 text-body">
                <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-error" />
                {issueText(t, issue, nameOf)}
              </li>
            ))}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
