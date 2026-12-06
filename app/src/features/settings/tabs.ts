export const SETTINGS_TABS = ["preferences", "collection", "data"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];
