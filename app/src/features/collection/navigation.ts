import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import type { CollectionSearch } from "@/features/collection/search";

/** Changes the collection's search params; any filter change returns to the first page. */
export function useCollectionNavigation() {
  const navigate = useNavigate();
  return useCallback(
    (update: (search: CollectionSearch) => CollectionSearch, { keepPage = false } = {}) =>
      void navigate({
        to: "/collection",
        search: (previous) => {
          const next = update(previous as CollectionSearch);
          return keepPage ? next : { ...next, page: undefined };
        },
      }),
    [navigate],
  );
}
