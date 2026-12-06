import { Link, useNavigate } from "@tanstack/react-router";
import { Check, MoreHorizontal, Plus, RotateCcw, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ThemeMode } from "@/bindings";
import { notifySuccess } from "@/api/notify";
import { useDeleteTheme, useResetBuiltinTheme, useRestoreTheme, useUpdateSettings } from "@/api/queries";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { RenameThemeDialog } from "@/features/settings/themes/RenameThemeDialog";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";
import { BUILTIN_THEMES, THEME_SWATCHES, useThemeRegistry, type ThemeEntry } from "@/theme/themes";

/**
 * Preferences › Theme: a card per theme (built-in, then the user's), a click applies it at once;
 * a menu per card to edit, duplicate, rename, put back as shipped or delete — built-in themes
 * included; a last card to create one. Built-in themes deleted can be put back below.
 */
export function ThemePicker({ active, mode }: { active: string; mode: ThemeMode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const update = useUpdateSettings();
  const { themes, library } = useThemeRegistry();
  const remove = useDeleteTheme();
  const restore = useRestoreTheme();
  const reset = useResetBuiltinTheme();
  const [renaming, setRenaming] = useState<ThemeEntry | null>(null);
  const [deleting, setDeleting] = useState<ThemeEntry | null>(null);
  const [resetting, setResetting] = useState<ThemeEntry | null>(null);
  const removed = BUILTIN_THEMES.filter((id) => library.data?.removedBuiltins.includes(id));
  /** Where the preference goes when `id` is deleted: the first theme left, as the core does. */
  const fallbackFor = (id: string) => themes.find((entry) => entry.id !== id)?.name ?? "";

  const confirmDelete = async (entry: ThemeEntry) => {
    const wasActive = active === entry.id;
    const fallback = fallbackFor(entry.id);
    const outcome = await remove
      .mutateAsync(entry.id)
      .then((record) => ({ record }))
      .catch(() => null);
    setDeleting(null);
    if (!outcome) return;
    // What was deleted is kept here for the toast's « Annuler », which puts it back as it was:
    // its record, or for a built-in theme never edited, the theme as shipped.
    const undo = () =>
      (outcome.record ? restore.mutateAsync(outcome.record) : reset.mutateAsync(entry.id))
        .then(() => wasActive && update.mutate({ theme: entry.id }))
        .catch(() => undefined);
    notifySuccess(wasActive ? t("themes.deletedActive", { fallback }) : t("themes.deleted"), {
      action: { label: t("toasts.undo"), onClick: () => void undo() },
    });
  };

  const confirmReset = async (entry: ThemeEntry) => {
    await reset.mutateAsync(entry.id).catch(() => undefined);
    setResetting(null);
    notifySuccess(
      t("themes.resetDone", { name: t(`themes.${entry.id as (typeof BUILTIN_THEMES)[number]}`) }),
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label={t("settings.theme")} className="grid grid-cols-themes gap-3">
        {themes.map((entry) => (
          <ThemeCard
            key={entry.id}
            entry={entry}
            mode={mode}
            active={active === entry.id}
            last={themes.length === 1}
            onSelect={() => update.mutate({ theme: entry.id })}
            onEdit={() => void navigate({ to: "/settings/themes/$themeId", params: { themeId: entry.id } })}
            onDuplicate={() => void navigate({ to: "/settings/themes/new", search: { from: entry.id } })}
            onRename={() => setRenaming(entry)}
            onReset={() => setResetting(entry)}
            onDelete={() => setDeleting(entry)}
          />
        ))}
        <Link
          to="/settings/themes/new"
          className="flex min-h-24 items-center justify-center gap-2 rounded-md border border-dashed border-border p-2 text-body-strong text-primary-text hover:bg-surface-hover"
        >
          <Plus aria-hidden className="size-4" />
          {t("themes.create")}
        </Link>
      </div>
      <p className="text-caption text-fg-secondary">{t("themes.help")}</p>
      {removed.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-caption text-fg-secondary">
          {t("themes.removed")}
          {removed.map((id) => (
            <Button
              key={id}
              variant="outlined"
              size="sm"
              loading={reset.isPending}
              onClick={() => reset.mutate(id)}
            >
              <RotateCcw aria-hidden className="size-3.5" />
              {t("themes.putBack", { name: t(`themes.${id}`) })}
            </Button>
          ))}
        </div>
      )}
      {library.isError && (
        <Alert
          tone="error"
          icon={<TriangleAlert aria-hidden className="size-4 text-error" />}
          title={t("themes.unavailable")}
          action={
            <Button
              variant="outlined"
              size="sm"
              loading={library.isFetching}
              onClick={() => void library.refetch()}
            >
              {t("states.retry")}
            </Button>
          }
        />
      )}

      <RenameThemeDialog theme={renaming} onClose={() => setRenaming(null)} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("themes.deleteTitle", { name: deleting?.name ?? "" })}
        confirmLabel={t("themes.deleteConfirm")}
        pending={remove.isPending}
        onConfirm={() => deleting && void confirmDelete(deleting)}
      >
        <p>
          {deleting &&
            active === deleting.id &&
            `${t("themes.deleteActive", { fallback: fallbackFor(deleting.id) })} `}
          {deleting?.kind === "builtin" && `${t("themes.deleteBuiltin")} `}
          {t("themes.deleteSafe")}
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={resetting !== null}
        onOpenChange={(open) => !open && setResetting(null)}
        title={t("themes.resetTitle", { name: resetting?.name ?? "" })}
        confirmLabel={t("themes.reset")}
        tone="primary"
        pending={reset.isPending}
        onConfirm={() => resetting && void confirmReset(resetting)}
      >
        <p>{t("themes.resetBody")}</p>
      </ConfirmDialog>
    </div>
  );
}

function ThemeCard({
  entry,
  mode,
  active,
  last,
  onSelect,
  onEdit,
  onDuplicate,
  onRename,
  onReset,
  onDelete,
}: {
  entry: ThemeEntry;
  mode: ThemeMode;
  active: boolean;
  /** The only theme left: it cannot be deleted. */
  last: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onRename: () => void;
  onReset: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const builtin = entry.kind === "builtin";
  const when = format.relative(entry.theme?.updatedAt);
  const subtitle = builtin
    ? entry.theme
      ? t("themes.builtinEdited", { when })
      : t("themes.builtin")
    : t("themes.custom", { when });
  return (
    <div
      data-theme-card={entry.id}
      className={cn(
        "relative flex min-w-0 flex-col gap-2 rounded-md border p-2",
        active ? "border-border-active bg-primary/12" : "border-border hover:bg-surface-hover",
      )}
    >
      {/* The swatch strip renders in the card's own theme: the palette variables are scoped by
          these two attributes, not only on <html> (stored themes' rules come from ThemeSync). */}
      <span
        aria-hidden
        className="flex h-7.5 overflow-hidden rounded-sm"
        data-theme={entry.id}
        data-mode={mode}
      >
        {THEME_SWATCHES.map((swatch) => (
          <span key={swatch} className={cn("flex-1", swatch)} />
        ))}
      </span>
      <div className="flex items-start gap-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* The whole card selects the theme: the button's hit area covers it. */}
          <button
            type="button"
            aria-pressed={active}
            onClick={onSelect}
            className="truncate text-left text-body-strong after:absolute after:inset-0 after:rounded-md"
          >
            {entry.name}
          </button>
          <span className="truncate text-caption text-fg-secondary" title={subtitle}>
            {subtitle}
          </span>
        </div>
        {active && (
          <Check
            role="img"
            aria-label={t("themes.active")}
            className="mt-0.5 size-4 shrink-0 text-primary-text"
          />
        )}
        <Menu>
          <MenuTrigger
            aria-label={t("themes.actions", { name: entry.name })}
            className="relative z-10 inline-flex size-control-sm shrink-0 items-center justify-center rounded-md text-fg-secondary hover:bg-surface-hover hover:text-fg"
          >
            <MoreHorizontal aria-hidden className="size-4" />
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={onEdit}>{t("themes.edit")}</MenuItem>
            <MenuItem onSelect={onDuplicate}>{t("themes.duplicate")}</MenuItem>
            <MenuItem onSelect={onRename}>{t("themes.rename")}</MenuItem>
            {builtin && entry.theme && <MenuItem onSelect={onReset}>{t("themes.reset")}</MenuItem>}
            <MenuItem tone="danger" disabled={last} onSelect={onDelete}>
              {last ? t("themes.deleteLast") : t("themes.delete")}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </div>
  );
}
