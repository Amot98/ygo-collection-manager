import { useRouterState } from "@tanstack/react-router";

export type Space = "collection" | "database" | "decks" | "wants";

/** Which space the window shows, if any (settings and the gallery are neither; the wishlist has no
 * filters of its own and is reached from the sidebar's foot). */
export function useSpace(): Space | null {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  if (pathname.startsWith("/collection")) return "collection";
  if (pathname.startsWith("/database")) return "database";
  if (pathname.startsWith("/decks")) return "decks";
  if (pathname.startsWith("/wants")) return "wants";
  return null;
}
