import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CardPrinting_Serialize as CardPrinting, DatabaseRarity } from "@/bindings";
import { toCoreError } from "@/api/core";
import { errorText, notifySuccess } from "@/api/notify";
import { useCard, useCorrectPrinting, useSets, useSettings } from "@/api/queries";
import { RarityName } from "@/components/domain/CardFacts";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { FILTER_RARITIES } from "@/domain/vocabulary";

const RARITY_CHOICES = FILTER_RARITIES as readonly DatabaseRarity[];

/**
 * « Corriger les impressions »: the card's printings as the Database has them, the user's
 * corrections marked; a printing upstream misses is added, a wrong one removed, a removed one
 * restored (`crates/ygo-core/src/database/corrections.rs`). Imports keep the corrections.
 */
export function PrintingsDialog({
  passcode,
  name,
  open,
  onOpenChange,
}: {
  passcode: number;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        width="lg"
        title={t("database.printings.title", { name })}
        description={t("database.printings.description")}
      >
        {open && <Printings passcode={passcode} />}
      </DialogContent>
    </Dialog>
  );
}

function Printings({ passcode }: { passcode: number }) {
  const { t } = useTranslation();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const detail = useCard(passcode, lang);
  const remove = useCorrectPrinting("remove");
  const restore = useCorrectPrinting("add");
  if (detail.isPending) return <Spinner label={t("states.loading")} />;
  const printings = detail.data?.printings ?? [];
  const removed = detail.data?.removedPrintings ?? [];
  const code = (p: CardPrinting) => `${p.set}-${p.number}`;
  const input = (p: CardPrinting) => ({ passcode, setCode: p.set, number: p.number, rarity: p.rarity });

  return (
    <div className="flex flex-col gap-5 pb-1">
      {printings.length === 0 ? (
        <p className="text-body text-fg-secondary">{t("database.printings.none")}</p>
      ) : (
        <PrintingTable
          printings={printings}
          action={(p) => (
            <IconButton
              size="sm"
              label={t("database.printings.remove", { code: code(p), rarity: t(`rarities.${p.rarity}`) })}
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(input(p), {
                  onSuccess: () => notifySuccess(t("database.printings.removedToast", { code: code(p) })),
                })
              }
            >
              <Trash2 aria-hidden className="size-4" />
            </IconButton>
          )}
        />
      )}

      {removed.length > 0 && (
        <section aria-labelledby={`removed-${passcode}`} className="flex flex-col gap-2">
          <h3 id={`removed-${passcode}`} className="text-body-strong">
            {t("database.printings.removedTitle")}
          </h3>
          <PrintingTable
            printings={removed}
            muted
            action={(p) => (
              <Button
                size="sm"
                variant="text"
                aria-label={t("database.printings.restoreLabel", {
                  code: code(p),
                  rarity: t(`rarities.${p.rarity}`),
                })}
                disabled={restore.isPending}
                onClick={() =>
                  restore.mutate(input(p), {
                    onSuccess: () => notifySuccess(t("database.printings.restoredToast", { code: code(p) })),
                  })
                }
              >
                <RotateCcw aria-hidden className="size-4" />
                {t("database.printings.restore")}
              </Button>
            )}
          />
        </section>
      )}

      <AddPrinting passcode={passcode} />
    </div>
  );
}

function PrintingTable({
  printings,
  action,
  muted = false,
}: {
  printings: CardPrinting[];
  action: (printing: CardPrinting) => ReactNode;
  muted?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <table className="w-full text-body">
      <thead className="text-left text-caption text-fg-secondary">
        <tr>
          <th className="py-1 font-semibold">{t("database.printings.code")}</th>
          <th className="py-1 font-semibold">{t("database.printings.set")}</th>
          <th className="py-1 font-semibold">{t("database.printings.rarity")}</th>
          <th className="py-1">
            <span className="sr-only">{t("database.printings.actions")}</span>
          </th>
        </tr>
      </thead>
      <tbody className={muted ? "text-fg-secondary" : undefined}>
        {printings.map((p) => (
          <tr key={`${p.set} ${p.number} ${p.rarity}`} className="border-t border-border">
            <td className="py-1.5 pr-3 font-mono text-code whitespace-nowrap">
              {p.set}-{p.number}
            </td>
            <td className="py-1.5 pr-3">{p.setName}</td>
            <td className="py-1.5 pr-3">
              <span className="inline-flex flex-wrap items-center gap-2">
                <RarityName rarity={p.rarity} />
                {p.added && (
                  <span className="text-caption text-fg-secondary">{t("database.printings.added")}</span>
                )}
              </span>
            </td>
            <td className="py-1.5 text-right">{action(p)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The form under the list: a set of the Database, the printed number, a rarity. */
function AddPrinting({ passcode }: { passcode: number }) {
  const { t } = useTranslation();
  const sets = useSets();
  const add = useCorrectPrinting("add", { silent: true });
  const [setCode, setSetCode] = useState<string | null>(null);
  const [number, setNumber] = useState("");
  const [rarity, setRarity] = useState<DatabaseRarity | undefined>(undefined);

  const error = add.error ? toCoreError(add.error) : null;
  const field = (path: string) => error?.fields.find((f) => f.path === path);
  const numberError =
    field("number")?.code === "taken"
      ? t("database.printings.taken")
      : field("number")
        ? t("database.printings.invalidNumber")
        : undefined;
  const setError = field("setCode") ? t("database.printings.unknownSet") : undefined;
  const otherError = error && !numberError && !setError ? errorText(error) : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!setCode || !number.trim() || !rarity) return;
    add.mutate(
      { passcode, setCode, number, rarity },
      {
        onSuccess: () => {
          notifySuccess(t("database.printings.addedToast", { code: `${setCode}-${number.trim()}` }));
          // The set and the rarity stay: the next printing is often the same set's.
          setNumber("");
          add.reset();
        },
      },
    );
  };

  return (
    <form
      onSubmit={submit}
      aria-labelledby={`add-printing-${passcode}`}
      className="flex flex-col gap-3 rounded-md border border-border bg-surface-sunken p-4"
    >
      <h3 id={`add-printing-${passcode}`} className="text-body-strong">
        {t("database.printings.addTitle")}
      </h3>
      {/* The set on its own line: its list shows each set's code and full name. */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-body-strong" aria-hidden>
            {t("database.printings.set")}
          </span>
          <Combobox
            label={t("database.printings.set")}
            placeholder={t("database.printings.setPlaceholder")}
            searchPlaceholder={t("database.printings.setSearch")}
            empty={t("database.printings.setEmpty")}
            options={(sets.data ?? []).map((s) => ({ value: s.code, label: `${s.code} · ${s.name}` }))}
            value={setCode ? [setCode] : []}
            onChange={(value) => setSetCode(value[0] ?? null)}
          />
          {setError && (
            <span role="alert" className="text-caption text-error">
              {setError}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field
            label={t("database.printings.number")}
            hint={t("database.printings.numberHint")}
            error={numberError}
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                value={number}
                maxLength={20}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                onChange={(event) => setNumber(event.target.value)}
              />
            )}
          </Field>
          <Field label={t("database.printings.rarity")}>
            {({ id }) => (
              <Select<DatabaseRarity>
                id={id}
                value={rarity}
                placeholder={t("database.printings.rarityPlaceholder")}
                onValueChange={setRarity}
                options={RARITY_CHOICES.map((r) => ({
                  value: r,
                  label: <RarityName rarity={r} />,
                  textValue: t(`rarities.${r}`),
                }))}
              />
            )}
          </Field>
        </div>
      </div>
      {otherError && (
        <p role="alert" className="text-caption text-error">
          {otherError}
        </p>
      )}
      <div>
        <Button type="submit" loading={add.isPending} disabled={!setCode || !number.trim() || !rarity}>
          <Plus aria-hidden className="size-4" />
          {t("database.printings.submit")}
        </Button>
      </div>
    </form>
  );
}
