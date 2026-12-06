export const SETTINGS_TABS = ["preferences", "collection", "data", "releases"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];
