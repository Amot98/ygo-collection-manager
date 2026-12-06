import { Info, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CollectionRow_Serialize as CollectionRow } from "@/bindings";
import { notifySuccess } from "@/api/notify";
import { useBulkUpdate, useCollectionSummary, useDeleteCards, useUndo } from "@/api/queries";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { Alert } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { rowValue } from "@/features/collection/value";
import { useFormat } from "@/lib/format";

type Op = "keep" | "set" | "clear";

/**
 * « Modifier n exemplaires »: only the fields filled in are sent; text fields can
 * also be cleared (Q4). Set, rarity, language, condition and edition define a printing and are
 * edited one card at a time — said in the dialog, not hidden.
 */
export function BulkEditDialog({
  rows,
  open,
  onOpenChange,
}: {
  rows: CollectionRow[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const update = useBulkUpdate();
  const [comment, setComment] = useState<{ op: Op; value: string }>({ op: "keep", value: "" });
  const [archetype, setArchetype] = useState<{ op: Op; value: string }>({ op: "keep", value: "" });
  const [price, setPrice] = useState<{ op: "keep" | "set"; value: string }>({ op: "keep", value: "" });
  const count = rows.length;

  const priceCents = Math.round(Number(price.value.replace(",", ".")) * 100);
  const priceInvalid =
    price.op === "set" && (price.value.trim() === "" || !Number.isFinite(priceCents) || priceCents < 0);
  const nothing = comment.op === "keep" && archetype.op === "keep" && price.op === "keep";

  const reset = () => {
    setComment({ op: "keep", value: "" });
    setArchetype({ op: "keep", value: "" });
    setPrice({ op: "keep", value: "" });
  };

  const apply = () =>
    update.mutate(
      {
        ids: rows.map((r) => r.id),
        comment: comment.op === "set" ? { op: "set", value: comment.value } : { op: comment.op },
        archetype: archetype.op === "set" ? { op: "set", value: archetype.value } : { op: archetype.op },
        priceCents: price.op === "set" ? { op: "set", value: priceCents } : { op: "keep" },
      },
      {
        onSuccess: (outcome) => {
          notifySuccess(t("bulk.done", { count: outcome.affected }));
          reset();
          onOpenChange(false);
        },
      },
    );

  const textOps = [
    { value: "keep" as const, label: t("bulk.unchanged") },
    { value: "set" as const, label: t("bulk.set") },
    { value: "clear" as const, label: t("bulk.clear") },
  ];

  const textField = (
    label: string,
    state: { op: Op; value: string },
    setState: (s: { op: Op; value: string }) => void,
  ) => (
    <Field label={label}>
      {({ id }) => (
        <div className="flex gap-2">
          <SegmentedGroup<Op>
            label={label}
            value={state.op}
            onValueChange={(op) => setState({ ...state, op })}
            options={textOps}
          />
          <Input
            id={id}
            maxLength={100}
            disabled={state.op === "clear"}
            placeholder={t("bulk.mixed")}
            value={state.value}
            onChange={(e) => setState({ op: "set", value: e.target.value })}
          />
        </div>
      )}
    </Field>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent
        width="lg"
        title={t("bulk.title", { count })}
        footer={
          <>
            <Button variant="text" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={apply} loading={update.isPending} disabled={nothing || priceInvalid}>
              {update.isPending ? t("bulk.applying") : t("bulk.apply", { count })}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Alert tone="info" icon={<Info aria-hidden className="size-4 text-info" />} title={t("bulk.info")}>
            {t("bulk.notBulk")}
          </Alert>
          {textField(t("form.comment"), comment, setComment)}
          {textField(t("form.archetype"), archetype, setArchetype)}
          <Field label={t("form.price")} error={priceInvalid ? t("form.required") : undefined}>
            {({ id, invalid }) => (
              <div className="flex gap-2">
                <SegmentedGroup<"keep" | "set">
                  label={t("form.price")}
                  value={price.op}
                  onValueChange={(op) => setPrice({ ...price, op })}
                  options={[
                    { value: "keep", label: t("bulk.unchanged") },
                    { value: "set", label: t("bulk.set") },
                  ]}
                />
                <Input
                  id={id}
                  inputMode="decimal"
                  aria-invalid={invalid}
                  placeholder={t("bulk.mixed")}
                  value={price.value}
                  onChange={(e) => setPrice({ op: "set", value: e.target.value })}
                />
              </div>
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** « Supprimer n exemplaires ? » listing them and the value lost. */
export function BulkDeleteDialog({
  rows,
  open,
  onOpenChange,
  onDeleted,
}: {
  rows: CollectionRow[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const remove = useDeleteCards();
  const undo = useUndo();
  const summary = useCollectionSummary().data;
  const lost = rows.reduce((sum, row) => sum + rowValue(row), 0);
  const before = summary?.estimatedValueCents ?? 0;
  const shown = rows.slice(0, 8);

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("bulk.deleteTitle", { count: rows.length })}
      confirmLabel={remove.isPending ? t("bulk.deleting") : t("common.delete")}
      pending={remove.isPending}
      onConfirm={() =>
        remove.mutate(
          rows.map((r) => r.id),
          {
            onSuccess: (outcome) => {
              onOpenChange(false);
              onDeleted();
              notifySuccess(t("bulk.deleted", { count: outcome.affected }), {
                action: { label: t("toasts.undo"), onClick: () => undo.mutate() },
              });
            },
          },
        )
      }
    >
      <ul className="flex flex-col gap-1">
        {shown.map((row) => (
          <li key={row.id} className="flex justify-between gap-2 text-body text-fg">
            <span className="truncate">
              {row.name} <span className="font-mono text-code text-fg-secondary">{row.set}</span>
            </span>
            <span className="tabular-nums">×{row.quantity}</span>
          </li>
        ))}
        {rows.length > shown.length && (
          <li className="text-caption">{t("bulk.deleteMore", { count: rows.length - shown.length })}</li>
        )}
      </ul>
      <Alert tone="error" icon={<TriangleAlert aria-hidden className="size-4 text-error" />}>
        {t("bulk.deleteValue", {
          amount: format.money(lost),
          before: format.money(before),
          after: format.money(Math.max(0, before - lost)),
        })}
      </Alert>
      <span className="text-caption">{t("bulk.deleteUndo")}</span>
    </ConfirmDialog>
  );
}
