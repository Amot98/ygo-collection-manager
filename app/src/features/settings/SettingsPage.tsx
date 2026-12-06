import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, Download, FolderOpen, Layers, Palette, ScrollText } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CardLanguage, ThemeId, ThemeMode, UiLanguage } from "@/bindings";
import { useAppInfo, useCheckUpdate, useOpenDataDir, useSettings, useUpdateSettings } from "@/api/queries";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { CollectionSettings } from "@/features/settings/CollectionSettings";
import { DataSettings } from "@/features/settings/DataSettings";
import { ReleaseNotes } from "@/features/settings/ReleaseNotes";
import { cn } from "@/lib/cn";
import { SETTINGS_TABS } from "@/features/settings/tabs";
import { THEME_SWATCHES, THEMES } from "@/theme/themes";

const TAB_ICON = { preferences: Palette, collection: Layers, data: Download, releases: ScrollText } as const;

export function SettingsPage() {
  const { t } = useTranslation();
  const { tab } = useParams({ from: "/settings/$tab" });

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <Link to="/collection" className="inline-flex items-center gap-2 text-body-strong text-primary-text">
        <ArrowLeft aria-hidden className="size-4" />
        {t("nav.backToCollection")}
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-h1">{t("settings.title")}</h1>
        <p className="text-body text-fg-secondary">{t("settings.subtitle")}</p>
      </div>

      <nav aria-label={t("settings.title")} className="flex gap-1 border-b border-border">
        {SETTINGS_TABS.map((id) => (
          <Link
            key={id}
            to="/settings/$tab"
            params={{ tab: id }}
            className="-mb-px flex items-center gap-2 border-b-2 border-transparent px-4 py-2 text-body-strong text-fg-secondary hover:text-fg"
            activeProps={{ className: "border-primary text-primary-text", "aria-current": "page" }}
          >
            {(() => {
              const Icon = TAB_ICON[id];
              return <Icon aria-hidden className="size-4" />;
            })()}
            {t(`settings.tabs.${id}`)}
          </Link>
        ))}
      </nav>

      {tab === "collection" ? (
        <CollectionSettings />
      ) : tab === "data" ? (
        <DataSettings />
      ) : tab === "releases" ? (
        <ReleaseNotes />
      ) : (
        <Preferences />
      )}
    </div>
  );
}

function Preferences() {
  const { t } = useTranslation();
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  const openDataDir = useOpenDataDir();
  if (!settings) return null;

  return (
    <div className="flex flex-col divide-y divide-border rounded-md border border-border bg-paper">
      <SettingRow label={t("settings.uiLanguage")} hint={t("settings.uiLanguageHint")}>
        <Segmented<UiLanguage>
          label={t("settings.uiLanguage")}
          value={settings.uiLanguage}
          options={[
            { value: "fr", label: t("uiLanguages.fr") },
            { value: "en", label: t("uiLanguages.en") },
          ]}
          onChange={(uiLanguage) => update.mutate({ uiLanguage })}
        />
      </SettingRow>

      <SettingRow label={t("settings.cardLanguage")} hint={t("settings.cardLanguageHint")}>
        <Select<CardLanguage>
          label={t("settings.cardLanguage")}
          value={settings.cardLanguage}
          onValueChange={(cardLanguage) => update.mutate({ cardLanguage })}
          options={(["fr", "en", "de", "it", "es", "pt"] as const).map((value) => ({
            value,
            label: t(`cardLanguages.${value}`),
          }))}
          className="w-48"
        />
      </SettingRow>

      <SettingRow label={t("settings.mode")} hint={t("settings.modeHint")}>
        <Segmented<ThemeMode>
          label={t("settings.mode")}
          value={settings.mode}
          options={[
            { value: "dark", label: t("modes.dark") },
            { value: "light", label: t("modes.light") },
          ]}
          onChange={(mode) => update.mutate({ mode })}
        />
      </SettingRow>

      <SettingRow label={t("settings.theme")} hint={t("settings.themeHint")}>
        <div role="group" aria-label={t("settings.theme")} className="flex gap-3">
          {THEMES.map((theme) => (
            <ThemeCard
              key={theme.id}
              id={theme.id}
              label={t(theme.labelKey)}
              mode={settings.mode}
              active={settings.theme === theme.id}
              onSelect={() => update.mutate({ theme: theme.id })}
            />
          ))}
        </div>
      </SettingRow>

      <SettingRow label={t("update.title")} hint={t("update.hint")}>
        <Updates
          checkUpdates={settings.checkUpdates}
          onToggle={(checkUpdates) => update.mutate({ checkUpdates })}
        />
      </SettingRow>

      <SettingRow label={t("app.name")} hint={t("app.tagline")}>
        <Button variant="outlined" onClick={() => openDataDir.mutate()} loading={openDataDir.isPending}>
          <FolderOpen aria-hidden className="size-4" />
          {t("settings.openDataDir")}
        </Button>
      </SettingRow>
    </div>
  );
}

/** The start-up check and « Rechercher une mise à jour »; what is found shows in the banner. */
function Updates({ checkUpdates, onToggle }: { checkUpdates: boolean; onToggle: (value: boolean) => void }) {
  const { t } = useTranslation();
  const check = useCheckUpdate();
  const version = useAppInfo().data?.version ?? "";
  return (
    <div className="flex flex-col items-end gap-2">
      <label className="flex items-center gap-2 text-body">
        {t("update.auto")}
        <Switch checked={checkUpdates} onCheckedChange={onToggle} />
      </label>
      <div className="flex items-center gap-3">
        {check.isSuccess && !check.data && (
          <span role="status" className="text-caption text-success">
            {t("update.upToDate", { version })}
          </span>
        )}
        <Button variant="outlined" size="sm" loading={check.isPending} onClick={() => check.mutate()}>
          {t("update.check")}
        </Button>
      </div>
    </div>
  );
}

function SettingRow({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 p-4">
      <div className="flex flex-col">
        <span className="text-body-strong">{label}</span>
        <span className="text-caption text-fg-secondary">{hint}</span>
      </div>
      {children}
    </div>
  );
}

function ThemeCard({
  id,
  label,
  mode,
  active,
  onSelect,
}: {
  id: ThemeId;
  label: string;
  mode: ThemeMode;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      data-theme-card={id}
      onClick={onSelect}
      className={cn(
        "flex flex-col gap-2 rounded-md border p-2 text-left text-caption",
        active ? "border-border-active bg-primary/12" : "border-border hover:bg-surface-hover",
      )}
    >
      {/* The swatch strip renders in the card's own theme: the palette variables are scoped by
          these two attributes, not only on <html>. */}
      <span className="flex h-6 overflow-hidden rounded-sm" data-theme={id} data-mode={mode}>
        {THEME_SWATCHES.map((swatch) => (
          <span key={swatch} className={cn("w-8", swatch)} />
        ))}
      </span>
      {label}
    </button>
  );
}
