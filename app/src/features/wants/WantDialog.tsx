import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CollectionRarity, WantInput_Deserialize as WantInput } from "@/bindings";
import { toCoreError } from "@/api/core";
import { errorText, notifySuccess } from "@/api/notify";
import { useAddWants, useCard, useSettings, useUpdateWant } from "@/api/queries";
import { useUiState, type WantFormTarget } from "@/components/layout/UiState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { SuggestInput } from "@/components/ui/suggest-input";
import { FILTER_RARITIES } from "@/domain/vocabulary";
import { CardNameField, type PickedCard } from "@/features/card-form/CardNameField";

const ANY = "ANY";

type FormState = {
  card: PickedCard | null;
  setCode: string;
  rarity: CollectionRarity | typeof ANY;
  quantity: string;
  max: string;
};

const priceText = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

function initial(target: WantFormTarget): FormState {
  if (target.mode === "edit") {
    const { want } = target;
    return {
      card: { passcode: want.passcode, name: want.name },
      setCode: want.setCode ?? "",
      rarity: want.rarity ?? ANY,
      quantity: String(want.quantity),
      max: want.maxPriceCents != null ? priceText(want.maxPriceCents) : "",
    };
  }
  return {
    card: target.passcode != null && target.name ? { passcode: target.passcode, name: target.name } : null,
    setCode: target.setCode ?? "",
    rarity: target.rarity ?? ANY,
    quantity: "1",
    max: "",
  };
}

/** « Ajouter un souhait » / « Modifier le souhait », opened from anywhere through `openWantForm`. */
export function WantDialog() {
  const { wantForm, closeWantForm } = useUiState();
  return (
    <Dialog open={wantForm !== null} onOpenChange={(open) => !open && closeWantForm()}>
      {wantForm && (
        <WantForm
          key={wantForm.mode === "edit" ? wantForm.want.id : `add:${wantForm.passcode ?? ""}`}
          target={wantForm}
          onDone={closeWantForm}
        />
      )}
    </Dialog>
  );
}

function WantForm({ target, onDone }: { target: WantFormTarget; onDone: () => void }) {
  const { t } = useTranslation();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const [form, setForm] = useState<FormState>(() => initial(target));
  const [submitted, setSubmitted] = useState(false);
  const [taken, setTaken] = useState(false);
  const add = useAddWants({ silent: true });
  const update = useUpdateWant({ silent: true });
  const editing = target.mode === "edit";
  const set = (patch: Partial<FormState>) => {
    setForm((f) => ({ ...f, ...patch }));
    setTaken(false);
  };

  const detail = useCard(form.card?.passcode ?? null, lang);
  const printingSets = useMemo(() => {
    const sets = new Map<string, { name: string; rarities: Set<string> }>();
    for (const p of detail.data?.printings ?? []) {
      const entry = sets.get(p.set) ?? { name: p.setName, rarities: new Set<string>() };
      entry.rarities.add(p.rarity);
      sets.set(p.set, entry);
    }
    return sets;
  }, [detail.data]);
  const setCode = form.setCode.trim().toUpperCase();
  const inSet = printingSets.get(setCode);
  // The rarities the card has: in the chosen set, or in any of its sets.
  const known = new Set(
    inSet ? inSet.rarities : [...printingSets.values()].flatMap((entry) => [...entry.rarities]),
  );
  const rarities = (FILTER_RARITIES as readonly CollectionRarity[]).filter(
    (r) => known.size === 0 || known.has(r) || r === form.rarity,
  );
  const setSuggestions = [...printingSets]
    .filter(
      ([code, entry]) =>
        !setCode ||
        printingSets.has(setCode) ||
        code.startsWith(setCode) ||
        entry.name.toUpperCase().includes(setCode),
    )
    .map(([code, entry]) => ({ value: code, label: entry.name }));

  const quantity = Number(form.quantity);
  const quantityOk = Number.isInteger(quantity) && quantity >= 1 && quantity <= 99;
  const maxText = form.max.trim().replace(",", ".");
  const maxCents = maxText === "" ? null : Math.round(Number(maxText) * 100);
  const maxOk = maxCents === null || (Number.isFinite(maxCents) && maxCents >= 0 && maxCents <= 100_000_000);
  const errors = {
    card: submitted && !form.card ? t("wants.form.cardRequired") : null,
    quantity: submitted && !quantityOk ? t("wants.form.quantityInvalid") : null,
    max: submitted && !maxOk ? t("wants.form.maxInvalid") : null,
  };
  const pending = add.isPending || update.isPending;

  const submit = () => {
    setSubmitted(true);
    if (!form.card || !quantityOk || !maxOk) return;
    const input: WantInput = {
      passcode: form.card.passcode,
      setCode: setCode || null,
      rarity: form.rarity === ANY ? null : form.rarity,
      quantity,
      maxPriceCents: maxCents,
    };
    // Another want already has this target: said under the set, not as a failure.
    const failed = (error: unknown) => setTaken(toCoreError(error).fields.some((f) => f.code === "taken"));
    if (target.mode === "edit") {
      update
        .mutateAsync({ id: target.want.id, want: input })
        .then(() => {
          notifySuccess(t("wants.toast.saved"));
          onDone();
        })
        .catch(failed);
    } else {
      add
        .mutateAsync([input])
        .then((result) => {
          notifySuccess(result.merged > 0 ? t("wants.toast.merged", { quantity }) : t("wants.toast.added"), {
            description: form.card?.name,
          });
          onDone();
        })
        .catch(failed);
    }
  };
  const failure = taken ? null : (add.error ?? update.error);

  return (
    <DialogContent
      title={editing ? t("wants.form.editTitle") : t("wants.form.addTitle")}
      description={t("wants.form.description")}
      width="md"
      footer={
        <>
          <Button variant="text" onClick={onDone}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="want-form" loading={pending}>
            {editing ? t("wants.form.save") : t("wants.form.add")}
          </Button>
        </>
      }
    >
      <form
        id="want-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex flex-col gap-4 pb-1"
      >
        <Field label={t("wants.form.card")} required error={errors.card}>
          {({ id, describedBy, invalid }) => (
            <CardNameField
              id={id}
              lang={lang}
              value={form.card}
              invalid={invalid}
              describedBy={describedBy}
              onPick={(card) =>
                set({ card: { passcode: card.passcode, name: card.name }, setCode: "", rarity: ANY })
              }
              onClear={() => set({ card: null })}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field
            label={t("wants.form.set")}
            hint={inSet?.name ?? t("wants.form.setHint")}
            error={taken ? t("wants.form.taken") : null}
          >
            {({ id, describedBy, invalid }) => (
              <SuggestInput
                id={id}
                value={form.setCode}
                onChange={(next) => set({ setCode: next.toUpperCase() })}
                suggestions={setSuggestions}
                label={t("wants.form.set")}
                toggleLabel={printingSets.size ? t("wants.form.showSets") : undefined}
                invalid={invalid}
                describedBy={describedBy}
                maxLength={8}
                placeholder={t("wants.form.setPlaceholder")}
              />
            )}
          </Field>
          <Field label={t("wants.form.rarity")}>
            {({ id }) => (
              <Select<CollectionRarity | typeof ANY>
                id={id}
                value={form.rarity}
                onValueChange={(rarity) => set({ rarity })}
                options={[
                  { value: ANY, label: t("wants.form.anyRarity") },
                  ...rarities.map((r) => ({ value: r, label: t(`rarities.${r}`) })),
                ]}
              />
            )}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("wants.form.quantity")} required error={errors.quantity}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                inputMode="numeric"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={form.quantity}
                onChange={(e) => set({ quantity: e.target.value.replace(/\D/g, "").slice(0, 2) })}
                className="font-mono tabular-nums"
              />
            )}
          </Field>
          <Field label={t("wants.form.max")} hint={t("wants.form.maxHint")} error={errors.max}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                inputMode="decimal"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                placeholder={t("wants.form.maxPlaceholder")}
                value={form.max}
                onChange={(e) => set({ max: e.target.value })}
                className="font-mono tabular-nums"
              />
            )}
          </Field>
        </div>
        {failure != null && (
          <p role="alert" className="text-body text-error">
            {errorText(failure)}
          </p>
        )}
      </form>
    </DialogContent>
  );
}
