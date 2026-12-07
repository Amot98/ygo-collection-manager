import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, Download, FolderOpen, Layers, Moon, Palette, ScrollText, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CardLanguage, Language, ThemeMode, UiLanguage } from "@/bindings";
import { useAppInfo, useCheckUpdate, useOpenDataDir, useSettings, useUpdateSettings } from "@/api/queries";
import { Flag } from "@/components/domain/chips";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { CollectionSettings } from "@/features/settings/CollectionSettings";
import { DataSettings } from "@/features/settings/DataSettings";
import { ReleaseNotes } from "@/features/settings/ReleaseNotes";
import { SettingsFile } from "@/features/settings/SettingsFile";
import { cn } from "@/lib/cn";
import { SETTINGS_TABS } from "@/features/settings/tabs";
import { ThemePicker } from "@/features/settings/themes/ThemePicker";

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
    <div className="flex flex-col gap-6">
      <div className="flex flex-col divide-y divide-border rounded-md border border-border bg-paper">
        <SettingRow label={t("settings.uiLanguage")} hint={t("settings.uiLanguageHint")}>
          <Segmented<UiLanguage>
            label={t("settings.uiLanguage")}
            value={settings.uiLanguage}
            options={[
              { value: "fr", label: t("uiLanguages.fr"), leading: <Flag language="FR" /> },
              { value: "en", label: t("uiLanguages.en"), leading: <Flag language="EN" /> },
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
              textValue: t(`cardLanguages.${value}`),
              label: (
                <span className="inline-flex items-center gap-2">
                  <Flag language={value.toUpperCase() as Language} />
                  {t(`cardLanguages.${value}`)}
                </span>
              ),
            }))}
            className="w-48"
          />
        </SettingRow>

        <SettingRow label={t("settings.mode")} hint={t("settings.modeHint")}>
          <Segmented<ThemeMode>
            label={t("settings.mode")}
            value={settings.mode}
            options={[
              { value: "dark", label: t("modes.dark"), icon: Moon },
              { value: "light", label: t("modes.light"), icon: Sun },
            ]}
            onChange={(mode) => update.mutate({ mode })}
          />
        </SettingRow>

        <SettingRow label={t("settings.theme")} hint={t("settings.themeHint")} stacked>
          <ThemePicker active={settings.theme} mode={settings.mode} />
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
      <SettingsFile />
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

function SettingRow({
  label,
  hint,
  stacked = false,
  children,
}: {
  label: string;
  hint: string;
  /** Label above the control, which takes the full width (the theme cards). */
  stacked?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex gap-6 p-4", stacked ? "flex-col gap-3" : "items-center justify-between")}>
      <div className="flex flex-col">
        <span className="text-body-strong">{label}</span>
        <span className="text-caption text-fg-secondary">{hint}</span>
      </div>
      {children}
    </div>
  );
}
