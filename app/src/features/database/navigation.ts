import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import { consistent, type DatabaseSearch } from "@/features/database/search";

/** Changes the Database's search params, dropping filters that no longer apply. */
export function useDatabaseNavigation() {
  const navigate = useNavigate();
  return useCallback(
    (update: (search: DatabaseSearch) => DatabaseSearch, { keepPage = false } = {}) =>
      void navigate({
        to: "/database",
        search: (previous) => {
          const next = consistent(update(previous as DatabaseSearch));
          return keepPage ? next : { ...next, page: undefined };
        },
      }),
    [navigate],
  );
}
