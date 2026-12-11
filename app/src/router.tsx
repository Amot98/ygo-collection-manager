import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  notFound,
  redirect,
} from "@tanstack/react-router";
import type { ImportScope } from "@/bindings";
import { AppShell } from "@/components/layout/AppShell";
import { ComponentGallery } from "@/features/gallery/ComponentGallery";
import { CollectionPage } from "@/features/collection/CollectionPage";
import { parseCollectionSearch } from "@/features/collection/search";
import { DatabasePage } from "@/features/database/DatabasePage";
import { DeckBuilderPage } from "@/features/decks/DeckBuilderPage";
import { DecksHome } from "@/features/decks/DecksHome";
import { parseDeckSearch } from "@/features/decks/search";
import { parseDatabaseSearch } from "@/features/database/search";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { SETTINGS_TABS, type SettingsTab } from "@/features/settings/tabs";
import { ThemeEditorPage } from "@/features/settings/themes/ThemeEditorPage";
import { WantsPage } from "@/features/wants/WantsPage";

/**
 * Routes. The window has no address bar, so history lives in memory; filters,
 * sort, page and view live in each space's validated search params.
 */
const rootRoute = createRootRoute({ component: AppShell });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/collection" });
  },
});

export const collectionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/collection",
  validateSearch: (search: Record<string, unknown>) => parseCollectionSearch(search),
  component: CollectionPage,
});

export const databaseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/database",
  validateSearch: (search: Record<string, unknown>) => parseDatabaseSearch(search),
  component: DatabasePage,
});

export const decksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/decks",
  component: DecksHome,
});

/** A new deck: it exists only here until its first save. */
export const newDeckRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/decks/nouveau",
  validateSearch: (search: Record<string, unknown>) => parseDeckSearch(search),
  component: DeckBuilderPage,
});

export const deckRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/decks/$deckId",
  validateSearch: (search: Record<string, unknown>) => parseDeckSearch(search),
  component: DeckBuilderPage,
});

export const wantsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/wants",
  component: WantsPage,
});

const IMPORT_SCOPES: readonly ImportScope[] = ["DATABASE", "SET", "CARD", "BANLIST", "GENESYS"];

/** Paramètres opened on an import: `?scope=GENESYS`, or `?scope=CARD&passcode=…`. */
export type SettingsSearch = { scope?: ImportScope; passcode?: string };

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/$tab",
  validateSearch: (search: Record<string, unknown>): SettingsSearch => ({
    ...(IMPORT_SCOPES.includes(search.scope as ImportScope) ? { scope: search.scope as ImportScope } : {}),
    ...(typeof search.passcode === "string" || typeof search.passcode === "number"
      ? { passcode: String(search.passcode) }
      : {}),
  }),
  params: {
    parse: ({ tab }) => {
      if (!(SETTINGS_TABS as readonly string[]).includes(tab)) throw notFound();
      return { tab: tab as SettingsTab };
    },
    stringify: ({ tab }) => ({ tab }),
  },
  component: SettingsPage,
});

/** The theme editor: a new theme (optionally a copy of `from`), or an existing custom theme. */
export const newThemeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/themes/new",
  validateSearch: (search: Record<string, unknown>): { from?: string } =>
    typeof search.from === "string" ? { from: search.from } : {},
  component: ThemeEditorPage,
});

export const editThemeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/themes/$themeId",
  component: ThemeEditorPage,
});

/** Every domain component in every variant: what the screenshot tests compare. */
const galleryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/__gallery",
  component: ComponentGallery,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  collectionRoute,
  databaseRoute,
  decksRoute,
  newDeckRoute,
  deckRoute,
  wantsRoute,
  settingsRoute,
  newThemeRoute,
  editThemeRoute,
  galleryRoute,
]);

export function createAppRouter(initialPath = "/collection") {
  return createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [initialPath] }) });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
