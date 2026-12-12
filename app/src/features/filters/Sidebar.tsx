import { SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/**
 * The filter part of the sidebar: title and count, saved filters, the groups (scrolling), and
 * « Réinitialiser » kept at the bottom. Filters apply as they change: no « Appliquer ».
 */
export function FilterSidebar({
  count,
  saved,
  onReset,
  children,
}: {
  count: number;
  saved: ReactNode;
  onReset: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex items-center justify-between px-5 pt-3 pb-2">
        <h2 className="flex items-center gap-2 text-body-strong">
          <SlidersHorizontal aria-hidden className="size-4 text-fg-secondary" />
          {t("nav.filtersAndSort")}
        </h2>
        {count > 0 && (
          <span
            className="inline-flex size-5 items-center justify-center rounded-full bg-primary text-overline text-primary-fg tabular-nums"
            aria-label={t("filters.count", { count })}
          >
            {count}
          </span>
        )}
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto px-5">
        <div className="border-b border-border pb-3">{saved}</div>
        {children}
      </div>
      <div className="border-t border-border px-5 py-3">
        <Button variant="outlined" className="w-full" disabled={count === 0} onClick={onReset}>
          {t("common.reset")}
        </Button>
      </div>
    </>
  );
}
