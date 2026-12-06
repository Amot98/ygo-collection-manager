import { Link, useBlocker, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { Check, ChevronRight, SearchX } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ThemeMode } from "@/bindings";
import { toCoreError } from "@/api/core";
import { notifyFailure, notifySuccess } from "@/api/notify";
import { useSaveTheme, useSettings, useThemeLibrary, useUpdateSettings } from "@/api/queries";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { AdvancedTokens } from "@/features/settings/themes/AdvancedTokens";
import { ContrastPanel } from "@/features/settings/themes/ContrastPanel";
import { SeedField, StartFrom } from "@/features/settings/themes/SeedFields";
import { themeNameError } from "@/features/settings/themes/input";
import { ThemeNameField } from "@/features/settings/themes/ThemeNameField";
import { ThemePreview } from "@/features/settings/themes/ThemePreview";
import {
  auditPalette,
  BUILTIN_SEEDS,
  customPalette,
  normalizeHex,
  TOKEN_PATHS,
  type Mode,
  type Seed,
  type ThemeSeeds,
} from "@/theme/derive";
import { copyName, paletteOf, takenNames, useThemeRegistry, type ThemeEntry } from "@/theme/themes";

const SEEDS: Seed[] = ["primary", "secondary", "accent", "neutral"];

/** What the editor holds: the text typed in each field (valid or not). */
export type Draft = {
  name: string;
  seeds: Record<Seed, string>;
  overrides: Record<Mode, Record<string, string>>;
};

/**
 * `/settings/themes/new` (`?from=` a theme to copy) and `/settings/themes/$themeId`: works out
 * what the editor starts from, then hands over to it.
 */
export function ThemeEditorPage() {
  const { t } = useTranslation();
  const params = useParams({ strict: false });
  const search = useSearch({ strict: false });
  const library = useThemeLibrary();
  const { themes } = useThemeRegistry();
  const themeId = params.themeId;
  const from = (search as { from?: string }).from;

  if (library.isPending) {
    return (
      <p role="status" className="flex items-center gap-2 p-10 text-body text-fg-secondary">
        <Spinner />
        {t("states.loading")}
      </p>
    );
  }
  const draftOf = (entry: ThemeEntry, name: string): Draft => ({
    name,
    seeds: { ...entry.seeds },
    overrides: { dark: { ...entry.overrides?.dark }, light: { ...entry.overrides?.light } },
  });

  if (themeId) {
    // Built-in themes are edited like the user's own; untouched, they start from their seeds.
    const entry = themes.find((e) => e.id === themeId);
    if (!entry) return <ThemeNotFound />;
    return (
      <ThemeEditor
        key={entry.id}
        editing={{ id: entry.id, name: entry.name }}
        initial={draftOf(entry, entry.name)}
      />
    );
  }

  const taken = takenNames(library.data);
  const copy = (name: string) =>
    copyName(name, taken, (base, n) =>
      n === 1 ? t("themes.copyName", { name: base }) : t("themes.copyNameN", { name: base, n }),
    );
  const source = from ? themes.find((e) => e.id === from) : undefined;
  const initial: Draft = source
    ? draftOf(source, copy(source.name))
    : { name: "", seeds: { ...BUILTIN_SEEDS.darkMagician }, overrides: { dark: {}, light: {} } };
  return <ThemeEditor key={`new:${from ?? ""}`} editing={null} initial={initial} />;
}

function ThemeNotFound() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="flex min-h-full items-center justify-center p-10">
      <EmptyState
        icon={SearchX}
        title={t("themeEditor.notFound")}
        actions={
          <Button onClick={() => void navigate({ to: "/settings/$tab", params: { tab: "preferences" } })}>
            {t("themeEditor.back")}
          </Button>
        }
      >
        <p>{t("themeEditor.notFoundBody")}</p>
      </EmptyState>
    </div>
  );
}

/** The last valid colour of each field: an invalid code keeps the preview on the previous one. */
function useValidSeeds(text: Record<Seed, string>): ThemeSeeds {
  const [valid, setValid] = useState<ThemeSeeds>(() => ({
    ...BUILTIN_SEEDS.darkMagician,
    ...validOnly(text),
  }));
  const next = { ...valid, ...validOnly(text) };
  const changed = SEEDS.some((seed) => next[seed] !== valid[seed]);
  if (changed) setValid(next);
  return changed ? next : valid;
}

function validOnly(text: Record<Seed, string>): Partial<ThemeSeeds> {
  const out: Partial<ThemeSeeds> = {};
  for (const seed of SEEDS) {
    const hex = normalizeHex(text[seed]);
    if (hex && text[seed].startsWith("#")) out[seed] = hex;
  }
  return out;
}

function validOverrides(draft: Draft): Record<Mode, Record<string, string>> {
  const pick = (mode: Mode) =>
    Object.fromEntries(
      Object.entries(draft.overrides[mode])
        .map(([token, text]) => [token, text.startsWith("#") ? normalizeHex(text) : null] as const)
        .filter(
          (entry): entry is [string, string] => entry[1] !== null && TOKEN_PATHS.includes(entry[0] as never),
        ),
    );
  return { dark: pick("dark"), light: pick("light") };
}

const isValidText = (text: string) => text.startsWith("#") && normalizeHex(text) !== null;

function ThemeEditor({ editing, initial }: { editing: { id: string; name: string } | null; initial: Draft }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const settings = useSettings().data;
  const library = useThemeLibrary();
  const save = useSaveTheme();
  const applyTheme = useUpdateSettings();

  const [draft, setDraft] = useState<Draft>(initial);
  const [nameTouched, setNameTouched] = useState(false);
  const [serverTaken, setServerTaken] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<ThemeMode>(settings?.mode ?? "dark");
  const [confirmFailing, setConfirmFailing] = useState(false);

  const seeds = useValidSeeds(draft.seeds);
  const overrides = useMemo(() => validOverrides(draft), [draft]);
  // Dragging the native picker sends a value per frame: the preview follows when React has time.
  const deferred = useDeferredValue(useMemo(() => ({ seeds, overrides }), [seeds, overrides]));
  const palettes = useMemo(
    // A built-in theme whose colours are left as shipped keeps its exact palette (`paletteOf`).
    () => {
      const theme = { id: editing?.id ?? "", ...deferred };
      return { dark: paletteOf(theme, "dark"), light: paletteOf(theme, "light") };
    },
    [deferred, editing?.id],
  );
  const audits = useMemo(
    () => ({ dark: auditPalette(palettes.dark), light: auditPalette(palettes.light) }),
    [palettes],
  );

  const nameError = themeNameError(draft.name, takenNames(library.data, editing?.id), serverTaken);
  const shownNameError = nameError === "nameTaken" || nameTouched ? nameError : null;
  const invalidHex =
    SEEDS.some((seed) => !isValidText(draft.seeds[seed])) ||
    (["dark", "light"] as const).some((mode) =>
      Object.values(draft.overrides[mode]).some((text) => text !== "" && !isValidText(text)),
    );
  const canSave = !nameError && !invalidHex;
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  // Leaving with unsaved changes asks first, however the editor is left.
  const allowLeave = useRef(false);
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  });
  const blocker = useBlocker({
    shouldBlockFn: () => dirtyRef.current && !allowLeave.current,
    enableBeforeUnload: false,
    withResolver: true,
  });
  const leave = () => void navigate({ to: "/settings/$tab", params: { tab: "preferences" } });

  const submit = (force = false) => {
    setNameTouched(true);
    if (!canSave || save.isPending) return;
    const failing = (["dark", "light"] as const).some((mode) => audits[mode].some((row) => !row.ok));
    if (failing && !force) {
      setConfirmFailing(true);
      return;
    }
    setConfirmFailing(false);
    const previous = settings?.theme;
    save.mutate(
      { id: editing?.id, theme: { name: draft.name.trim(), seeds, overrides } },
      {
        onSuccess: async (saved) => {
          await applyTheme.mutateAsync({ theme: saved.id }).catch(() => undefined);
          allowLeave.current = true;
          leave();
          notifySuccess(
            t("themes.saved", { name: saved.name }),
            previous && previous !== saved.id
              ? {
                  action: {
                    label: t("themes.revert"),
                    onClick: () => applyTheme.mutate({ theme: previous }),
                  },
                }
              : {},
          );
        },
        onError: (error) => {
          const core = toCoreError(error);
          if (core.fields.some((f) => f.path === "name" && f.code === "taken")) {
            setServerTaken(draft.name.trim());
            return;
          }
          notifyFailure(t("themes.saveFailed"), {
            description: t("themes.saveFailedBody"),
            action: { label: t("states.retry"), onClick: () => submitRef.current(true) },
          });
        },
      },
    );
  };
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });

  // Ctrl+S saves; Échap leaves (through the question above when something changed). Neither
  // acts while a dialog or menu of the page has the keyboard.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        submitRef.current();
      } else if (event.key === "Escape") {
        event.preventDefault();
        leave();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // `leave` only navigates; the listener is set once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setSeed = (seed: Seed, text: string) =>
    setDraft((current) => ({ ...current, seeds: { ...current.seeds, [seed]: text } }));
  const setOverride = (mode: Mode, token: string, text: string | null) =>
    setDraft((current) => {
      const next = Object.fromEntries(
        Object.entries(current.overrides[mode]).filter(([key]) => key !== token),
      );
      if (text !== null) next[token] = text;
      return { ...current, overrides: { ...current.overrides, [mode]: next } };
    });

  const failingModes = (["dark", "light"] as const)
    .map((mode) => ({ mode, count: audits[mode].filter((row) => !row.ok).length }))
    .filter((entry) => entry.count > 0);

  return (
    <div className="flex min-h-full flex-col">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border bg-paper px-10 py-5">
        <div className="flex min-w-0 flex-col gap-1">
          <nav aria-label={t("themeEditor.breadcrumb")}>
            <ol className="flex items-center gap-1 text-caption text-fg-secondary">
              <li>
                <Link
                  to="/settings/$tab"
                  params={{ tab: "preferences" }}
                  className="hover:text-fg hover:underline"
                >
                  {t("settings.title")}
                </Link>
              </li>
              <ChevronRight aria-hidden className="size-3.5" />
              <li>
                <Link
                  to="/settings/$tab"
                  params={{ tab: "preferences" }}
                  className="hover:text-fg hover:underline"
                >
                  {t("settings.tabs.preferences")}
                </Link>
              </li>
              <ChevronRight aria-hidden className="size-3.5" />
              <li aria-current="page">{t("settings.theme")}</li>
            </ol>
          </nav>
          <h1 className="truncate font-display text-h1">
            {editing ? t("themeEditor.editTitle", { name: editing.name }) : t("themeEditor.newTitle")}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-caption text-fg-secondary">{t("themeEditor.shortcuts")}</span>
          <Button variant="text" onClick={leave}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={() => submit()}
            disabled={!canSave}
            loading={save.isPending || applyTheme.isPending}
          >
            <Check aria-hidden className="size-4" />
            {t("themeEditor.save")}
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-8 px-10 py-7">
        <form
          className="flex w-theme-form max-w-full shrink-0 flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div onBlur={() => setNameTouched(true)}>
            <ThemeNameField
              value={draft.name}
              onChange={(name) => setDraft((current) => ({ ...current, name }))}
              error={shownNameError}
              autoFocus
            />
          </div>

          <StartFrom
            seeds={draft.seeds}
            onPick={(picked) => setDraft((current) => ({ ...current, seeds: { ...picked } }))}
          />

          <fieldset className="flex flex-col gap-4">
            <legend className="flex w-full items-baseline justify-between gap-2 pb-3">
              <span className="text-body-strong">{t("themeEditor.colours")}</span>
              <span className="text-caption text-fg-secondary">
                {t("themeEditor.coloursHint", { count: TOKEN_PATHS.length })}
              </span>
            </legend>
            {SEEDS.map((seed) => (
              <SeedField
                key={seed}
                seed={seed}
                text={draft.seeds[seed]}
                colour={seeds[seed]}
                onChange={(text) => setSeed(seed, text)}
              />
            ))}
          </fieldset>

          <ContrastPanel
            mode={previewMode}
            onModeChange={setPreviewMode}
            audits={audits}
            seeds={deferred.seeds}
            palette={customPalette({ seeds: deferred.seeds }, previewMode)}
          />

          <AdvancedTokens
            seeds={deferred.seeds}
            overrides={draft.overrides}
            mode={previewMode}
            onModeChange={setPreviewMode}
            onChange={setOverride}
          />

          <p className="text-caption text-fg-secondary">{t("themeEditor.domainHint")}</p>
          {/* Enter in a field saves, as in the other forms. */}
          <button type="submit" hidden tabIndex={-1} />
        </form>

        <div className="flex min-w-theme-preview-min flex-1 flex-col">
          <ThemePreview palette={palettes[previewMode]} mode={previewMode} onModeChange={setPreviewMode} />
        </div>
      </div>

      <ConfirmDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
        title={t("themeEditor.leaveTitle")}
        confirmLabel={t("themeEditor.leave")}
        cancelLabel={t("themeEditor.stay")}
        emphasis="cancel"
        onConfirm={() => blocker.proceed?.()}
      >
        <p>{editing ? t("themeEditor.leaveBody", { name: editing.name }) : t("themeEditor.leaveBodyNew")}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmFailing}
        onOpenChange={setConfirmFailing}
        title={t("themeEditor.failingTitle")}
        confirmLabel={t("themeEditor.saveAnyway")}
        tone="primary"
        pending={save.isPending}
        onConfirm={() => submit(true)}
      >
        {failingModes.map(({ mode, count }) => (
          <p key={mode}>{t("themeEditor.failing", { count, mode: t(`modes.${mode}`).toLowerCase() })}</p>
        ))}
        <p>{t("themeEditor.failingBody")}</p>
      </ConfirmDialog>
    </div>
  );
}
