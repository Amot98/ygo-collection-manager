import { Info } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Want_Serialize as Want, WantInput_Deserialize as WantInput } from "@/bindings";
import { notifyError, notifySuccess } from "@/api/notify";
import { useAddWants, useDeleteWants, useUpdateWants } from "@/api/queries";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { Alert } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { bulkWantChanges, type Op, wantInput } from "@/features/wants/bulk";

/**
 * « Modifier n souhaits »: the quantity and the maximum price. The card, the set and the rarity
 * are the target and change one want at a time — said in the dialog.
 */
export function WantBulkEditDialog({
  wants,
  open,
  onOpenChange,
}: {
  wants: Want[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const update = useUpdateWants();
  const [quantity, setQuantity] = useState<{ op: "keep" | "set"; value: string }>({ op: "keep", value: "" });
  const [max, setMax] = useState<{ op: Op; value: string }>({ op: "keep", value: "" });
  const count = wants.length;

  const quantityValue = Number(quantity.value);
  const quantityInvalid =
    quantity.op === "set" && !(Number.isInteger(quantityValue) && quantityValue >= 1 && quantityValue <= 99);
  const maxCents = Math.round(Number(max.value.trim().replace(",", ".")) * 100);
  const maxInvalid =
    max.op === "set" &&
    (max.value.trim() === "" || !Number.isFinite(maxCents) || maxCents < 0 || maxCents > 100_000_000);
  const nothing = quantity.op === "keep" && max.op === "keep";

  const reset = () => {
    setQuantity({ op: "keep", value: "" });
    setMax({ op: "keep", value: "" });
  };

  const apply = () => {
    const before = wants.map((want) => ({ id: want.id, want: wantInput(want) }));
    update.mutate(
      bulkWantChanges(wants, quantity.op === "set" ? quantityValue : null, {
        op: max.op,
        cents: max.op === "set" ? maxCents : null,
      }),
      {
        onSuccess: (affected) => {
          notifySuccess(t("wants.bulk.done", { count: affected }), {
            action: {
              label: t("wants.toast.undo"),
              onClick: () =>
                update.mutate(before, {
                  onSuccess: () => notifySuccess(t("wants.bulk.restored", { count: before.length })),
                }),
            },
          });
          reset();
          onOpenChange(false);
        },
      },
    );
  };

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
        title={t("wants.bulk.title", { count })}
        footer={
          <>
            <Button variant="text" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={apply}
              loading={update.isPending}
              disabled={nothing || quantityInvalid || maxInvalid}
            >
              {update.isPending ? t("bulk.applying") : t("wants.bulk.apply", { count })}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Alert tone="info" icon={<Info aria-hidden className="size-4 text-info" />} title={t("bulk.info")}>
            {t("wants.bulk.notBulk")}
          </Alert>
          <Field
            label={t("wants.form.quantity")}
            error={quantityInvalid ? t("wants.form.quantityInvalid") : undefined}
          >
            {({ id, invalid }) => (
              <div className="flex gap-2">
                <SegmentedGroup<"keep" | "set">
                  label={t("wants.form.quantity")}
                  value={quantity.op}
                  onValueChange={(op) => setQuantity({ ...quantity, op })}
                  options={[
                    { value: "keep", label: t("bulk.unchanged") },
                    { value: "set", label: t("bulk.set") },
                  ]}
                />
                <Input
                  id={id}
                  inputMode="numeric"
                  aria-invalid={invalid}
                  placeholder={t("bulk.mixed")}
                  value={quantity.value}
                  onChange={(e) => setQuantity({ op: "set", value: e.target.value })}
                />
              </div>
            )}
          </Field>
          <Field label={t("wants.form.max")} error={maxInvalid ? t("wants.form.maxInvalid") : undefined}>
            {({ id, invalid }) => (
              <div className="flex gap-2">
                <SegmentedGroup<Op>
                  label={t("wants.form.max")}
                  value={max.op}
                  onValueChange={(op) => setMax({ ...max, op })}
                  options={[
                    { value: "keep", label: t("bulk.unchanged") },
                    { value: "set", label: t("bulk.set") },
                    { value: "clear", label: t("wants.bulk.noMax") },
                  ]}
                />
                <Input
                  id={id}
                  inputMode="decimal"
                  aria-invalid={invalid}
                  disabled={max.op === "clear"}
                  placeholder={t("bulk.mixed")}
                  value={max.value}
                  onChange={(e) => setMax({ op: "set", value: e.target.value })}
                />
              </div>
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** « Retirer n souhaits ? » listing them; the toast brings them back. */
export function WantBulkDeleteDialog({
  wants,
  open,
  onOpenChange,
  onDeleted,
}: {
  wants: Want[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteWants();
  const add = useAddWants();
  const shown = wants.slice(0, 8);

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("wants.bulk.deleteTitle", { count: wants.length })}
      confirmLabel={remove.isPending ? t("bulk.deleting") : t("wants.bulk.deleteConfirm")}
      pending={remove.isPending}
      onConfirm={() =>
        remove.mutate(
          wants.map((w) => w.id),
          {
            onSuccess: (removed: WantInput[]) => {
              onOpenChange(false);
              onDeleted();
              notifySuccess(t("wants.bulk.deleted", { count: removed.length }), {
                action: {
                  label: t("wants.toast.undo"),
                  onClick: () =>
                    void add
                      .mutateAsync(removed)
                      .then(() => notifySuccess(t("wants.bulk.restored", { count: removed.length })))
                      .catch(notifyError),
                },
              });
            },
          },
        )
      }
    >
      <ul className="flex flex-col gap-1">
        {shown.map((want) => (
          <li key={want.id} className="flex justify-between gap-2 text-body text-fg">
            <span className="truncate">
              {want.name}{" "}
              {want.setCode && <span className="font-mono text-code text-fg-secondary">{want.setCode}</span>}
            </span>
            <span className="tabular-nums">×{want.quantity}</span>
          </li>
        ))}
        {wants.length > shown.length && (
          <li className="text-caption">{t("bulk.deleteMore", { count: wants.length - shown.length })}</li>
        )}
      </ul>
    </ConfirmDialog>
  );
}
