import * as PopoverPrimitive from "@radix-ui/react-popover";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { SegmentedGroup } from "@/components/ui/toggle-group";

import type { SortKey } from "@/features/results/sort";

/** « Tri : Modifié le ↓ · puis Prix ↓ » and a popover to build a multi-key sort. */
export function SortMenu<F extends string>({
  fields,
  value,
  onChange,
  defaultLabel,
}: {
  fields: readonly F[];
  value: SortKey<F>[];
  onChange: (value: SortKey<F>[]) => void;
  defaultLabel: string;
}) {
  const { t } = useTranslation();
  const label = (field: F) => t(`sort.fields.${field}` as "sort.fields.NAME");
  const arrow = (direction: string) => (direction === "desc" ? "↓" : "↑");
  const summary = value.length
    ? value
        .map((k, i) => `${i ? `${t("sort.then")} ` : ""}${label(k.field)} ${arrow(k.direction)}`)
        .join(" · ")
    : defaultLabel;
  const unused = fields.filter((f) => !value.some((k) => k.field === f));
  const update = (index: number, key: SortKey<F>) => onChange(value.map((k, i) => (i === index ? key : k)));

  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <Button variant="outlined" size="md">
          <ArrowUpDown aria-hidden className="size-4" />
          <span className="max-w-72 truncate">{t("sort.button", { value: summary })}</span>
          <ChevronDown aria-hidden className="size-4" />
        </Button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="end"
          sideOffset={4}
          className="z-50 flex w-96 flex-col gap-3 rounded-md border border-border bg-surface-elevated p-4 shadow-e2"
        >
          <h3 className="text-body-strong">{t("sort.title")}</h3>
          {value.length === 0 && <p className="text-caption text-fg-secondary">{defaultLabel}</p>}
          <ol className="flex flex-col gap-2">
            {value.map((key, index) => (
              <li key={key.field} className="flex items-center gap-2">
                <span className="w-5 text-caption text-fg-secondary tabular-nums">{index + 1}.</span>
                <Select<F>
                  label={t("sort.title")}
                  value={key.field}
                  onValueChange={(field) => update(index, { ...key, field })}
                  options={[key.field, ...unused].map((f) => ({ value: f, label: label(f) }))}
                  className="flex-1"
                />
                <SegmentedGroup<"asc" | "desc">
                  label={label(key.field)}
                  value={key.direction}
                  onValueChange={(direction) => update(index, { ...key, direction })}
                  options={[
                    { value: "asc", label: <ArrowUp aria-label={t("sort.asc")} className="size-4" /> },
                    { value: "desc", label: <ArrowDown aria-label={t("sort.desc")} className="size-4" /> },
                  ]}
                />
                <button
                  type="button"
                  aria-label={t("sort.remove")}
                  onClick={() => onChange(value.filter((_, i) => i !== index))}
                  className="rounded-sm p-1 text-fg-secondary hover:bg-surface-hover hover:text-fg"
                >
                  <X aria-hidden className="size-4" />
                </button>
              </li>
            ))}
          </ol>
          <div className="flex justify-between gap-2">
            <Button
              variant="text"
              size="sm"
              disabled={unused.length === 0}
              onClick={() => unused[0] && onChange([...value, { field: unused[0], direction: "asc" }])}
            >
              <Plus aria-hidden className="size-4" />
              {t("sort.add")}
            </Button>
            <Button variant="text" size="sm" disabled={value.length === 0} onClick={() => onChange([])}>
              {t("sort.reset")}
            </Button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
