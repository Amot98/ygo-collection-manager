import { useRouterState } from "@tanstack/react-router";

export type Space = "collection" | "database" | "decks";

/** Which space the window shows, if any (settings and the gallery are neither). */
export function useSpace(): Space | null {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  if (pathname.startsWith("/collection")) return "collection";
  if (pathname.startsWith("/database")) return "database";
  if (pathname.startsWith("/decks")) return "decks";
  return null;
}
