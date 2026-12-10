export const SETTINGS_TABS = ["preferences", "collection", "backup", "data", "releases"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];
