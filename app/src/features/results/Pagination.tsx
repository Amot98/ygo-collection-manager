import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { IconButton } from "@/components/ui/icon-button";
import { Select } from "@/components/ui/select";
import { useFormat } from "@/lib/format";

/** « Lignes par page · 1–50 sur 312 · ‹ › ». */
export function Pagination({
  page,
  pageSize,
  total,
  sizes,
  onPage,
  onSize,
}: {
  page: number;
  pageSize: number;
  total: number;
  sizes?: readonly number[];
  onPage: (page: number) => void;
  onSize?: (size: number) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <nav
      aria-label={t("table.pagination")}
      className="flex items-center justify-end gap-4 py-3 text-body text-fg-secondary"
    >
      {sizes && onSize && (
        <label className="flex items-center gap-2">
          {t("table.rowsPerPage")}
          <Select<string>
            label={t("table.rowsPerPage")}
            value={String(pageSize)}
            onValueChange={(value) => onSize(Number(value))}
            options={sizes.map((s) => ({ value: String(s), label: String(s) }))}
            className="w-20"
          />
        </label>
      )}
      <span className="tabular-nums">
        {t("table.range", { from: format.number(from), to: format.number(to), total: format.number(total) })}
      </span>
      <div className="flex gap-1">
        <IconButton label={t("common.previous")} disabled={page === 0} onClick={() => onPage(page - 1)}>
          <ChevronLeft aria-hidden className="size-5" />
        </IconButton>
        <IconButton label={t("common.next")} disabled={to >= total} onClick={() => onPage(page + 1)}>
          <ChevronRight aria-hidden className="size-5" />
        </IconButton>
      </div>
    </nav>
  );
}
