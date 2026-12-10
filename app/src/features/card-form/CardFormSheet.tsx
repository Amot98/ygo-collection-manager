import { Camera, Minus, Plus, RotateCw, ScanText, Trash2, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  CardLanguage,
  DatabaseRarity,
  CollectionRarity,
  Condition,
  FormPreset_Deserialize as FormPreset,
  Language,
  PhotoCard_Serialize as PhotoCard,
  PhotoRecognition_Serialize as PhotoRecognition,
  UpsertCard_Deserialize as UpsertCard,
} from "@/bindings";
import { toCoreError } from "@/api/core";
import { errorText, notifySuccess } from "@/api/notify";
import { useCore } from "@/api/CoreProvider";
import {
  useAddCard,
  useCard,
  useCardPrices,
  useDeleteCard,
  useRecognizeCardPhoto,
  useScanInbox,
  useSettings,
  useSettleScanPhoto,
  useUndo,
  useUpdateCard,
  useUpdateSettings,
} from "@/api/queries";
import { FLAG } from "@/components/domain/assets";
import { FirstEditionBadge, LanguageTag, ConditionChip } from "@/components/domain/chips";
import { useUiState, type CardFormTarget } from "@/components/layout/UiState";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, SheetContent } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/field";
import { SuggestInput } from "@/components/ui/suggest-input";
import { Alert, Kbd } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { CONDITION_DOT, CONDITIONS, LANGUAGES, RARITIES } from "@/domain/vocabulary";
import { CardNameField, type PickedCard } from "@/features/card-form/CardNameField";
import { onFilesDropped, pickFileToOpen } from "@/lib/files";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

const QUICK_PRICES = [10, 25, 50, 100, 200, 500, 1000];

/** What the OCR opens: phone photos (HEIC needs Windows' HEIF extension) and the usual images. */
const PHOTO_EXTENSIONS = ["jpg", "jpeg", "png", "heic", "heif", "webp", "bmp", "tif", "tiff"];

const isPhoto = (path: string) => PHOTO_EXTENSIONS.includes(path.split(".").pop()?.toLowerCase() ?? "");
const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

type FormState = {
  card: PickedCard | null;
  language: Language;
  set: string;
  rarity: CollectionRarity | "";
  condition: Condition;
  archetype: string;
  quantity: number;
  price: string;
  firstEdition: boolean;
  comment: string;
};

/** The defaults: French, NM, first edition, 0,10 €. */
const DEFAULTS: FormState = {
  card: null,
  language: "FR",
  set: "",
  rarity: "",
  condition: "NM",
  archetype: "",
  quantity: 1,
  price: "0.10",
  firstEdition: true,
  comment: "",
};

const priceText = (cents: number) => (cents / 100).toFixed(2);

/** Applies a stored preset, ignoring values an older version wrote that no longer exist. */
function withPreset(state: FormState, preset: FormPreset | null | undefined): FormState {
  if (!preset) return state;
  return {
    ...state,
    language: LANGUAGES.includes(preset.language as Language)
      ? (preset.language as Language)
      : state.language,
    set: preset.set ?? state.set,
    rarity: RARITIES.includes(preset.rarity as CollectionRarity)
      ? (preset.rarity as CollectionRarity)
      : state.rarity,
    condition: CONDITIONS.includes(preset.condition as Condition)
      ? (preset.condition as Condition)
      : state.condition,
    archetype: preset.archetype ?? state.archetype,
    firstEdition: preset.firstEdition ?? state.firstEdition,
    price: preset.priceCents != null ? priceText(preset.priceCents) : state.price,
  };
}

function initialState(target: CardFormTarget, preset: FormPreset | null | undefined): FormState {
  if (target.mode === "edit") {
    const c = target.card;
    return {
      card: { passcode: c.passcode, name: c.name },
      language: c.language,
      set: c.set,
      rarity: c.rarity,
      condition: c.condition,
      archetype: c.archetype ?? "",
      quantity: c.quantity,
      price: priceText(c.priceCents),
      firstEdition: c.firstEdition,
      comment: c.comment ?? "",
    };
  }
  const state = withPreset(DEFAULTS, preset);
  const [shown] = target.photo?.recognition.cards ?? [];
  if (target.photo && shown) {
    return {
      ...state,
      card: { passcode: shown.passcode, name: shown.name },
      set: shown.set ?? "",
      rarity: "",
      archetype: "",
      language: shown.language ?? state.language,
      firstEdition: target.photo.recognition.firstEdition || state.firstEdition,
    };
  }
  return {
    ...state,
    card: target.passcode && target.name ? { passcode: target.passcode, name: target.name } : null,
    set: target.set ?? state.set,
    archetype: target.archetype ?? state.archetype,
  };
}

/** The card form, a sheet over the right edge. */
export function CardFormSheet() {
  const { cardForm, closeCardForm } = useUiState();
  return (
    <Dialog open={cardForm !== null} onOpenChange={(open) => !open && closeCardForm()}>
      {cardForm && (
        <CardForm
          key={cardForm.mode === "edit" ? cardForm.card.id : `add:${cardForm.photo?.name ?? ""}`}
          target={cardForm}
          onClose={closeCardForm}
        />
      )}
    </Dialog>
  );
}

function CardForm({ target, onClose }: { target: CardFormTarget; onClose: () => void }) {
  const { t } = useTranslation();
  const format = useFormat();
  const core = useCore();
  const settings = useSettings().data;
  const updateSettings = useUpdateSettings();
  const lang: CardLanguage = settings?.cardLanguage ?? "fr";
  const editing = target.mode === "edit";
  const preset = editing ? null : settings?.formPreset;
  const [form, setForm] = useState<FormState>(() => initialState(target, preset));
  const [keepPreset, setKeepPreset] = useState(Boolean(preset));
  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [rank, setRank] = useState(1);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const add = useAddCard({ silent: true });
  const update = useUpdateCard({ silent: true });
  const remove = useDeleteCard();
  const undo = useUndo();
  const { openCardForm } = useUiState();
  const recognize = useRecognizeCardPhoto();
  const fromScan = target.mode === "add" ? (target.photo ?? null) : null;
  const scanInbox = useScanInbox();
  const settleScan = useSettleScanPhoto();
  const [photo, setPhoto] = useState<PhotoRecognition | null>(fromScan?.recognition ?? null);
  const [photoFailure, setPhotoFailure] = useState<unknown>(null);
  /** The name of a dropped file that is not a photo. */
  const [notAPhoto, setNotAPhoto] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  // A card from a photo takes its set's rarity once the set's printings are known, if only one.
  const [autoRarity, setAutoRarity] = useState(Boolean(fromScan));

  const detail = useCard(form.card?.passcode ?? null, lang);
  const prices = useCardPrices(form.card?.passcode ?? null);
  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  // Archetype follows the picked card unless typed by hand.
  const [archetypeFor, setArchetypeFor] = useState<number | null>(null);
  if (detail.data && !editing && archetypeFor !== detail.data.card.passcode) {
    setArchetypeFor(detail.data.card.passcode);
    if (!form.archetype) set({ archetype: detail.data.card.archetype ?? "" });
  }

  const printingSets = useMemo(() => {
    const sets = new Map<string, { name: string; numbers: string[]; rarities: DatabaseRarity[] }>();
    for (const p of detail.data?.printings ?? []) {
      const entry = sets.get(p.set) ?? { name: p.setName, numbers: [], rarities: [] };
      if (!entry.numbers.includes(p.number)) entry.numbers.push(p.number);
      if (!entry.rarities.includes(p.rarity)) entry.rarities.push(p.rarity);
      sets.set(p.set, entry);
    }
    return sets;
  }, [detail.data]);
  const setCode = form.set.trim().toUpperCase();
  // The set's rarities: the Database's printings, and those the user gave the card's Cardmarket
  // products in the set (an Overframe, which neither YGOPRODeck nor Cardmarket tells apart).
  const knownRarities = useMemo(() => {
    const rarities = new Set(printingSets.get(setCode)?.rarities);
    if (rarities.size === 0) return undefined;
    for (const p of prices.data ?? []) {
      if (p.setCode === setCode && p.rarityChosen && p.rarity) rarities.add(p.rarity);
    }
    return RARITIES.filter((r): r is DatabaseRarity => rarities.has(r as DatabaseRarity));
  }, [printingSets, setCode, prices.data]);
  // « Inconnue » is not offered; a row that already has it keeps it.
  const rarityOptions = (
    (knownRarities?.length ? knownRarities : RARITIES) as readonly CollectionRarity[]
  ).filter((r) => r !== "UNKNOWN" || form.rarity === "UNKNOWN");
  const setSuggestions = [...printingSets]
    .filter(
      ([code, entry]) =>
        !setCode ||
        printingSets.has(setCode) ||
        code.startsWith(setCode) ||
        entry.name.toUpperCase().includes(setCode),
    )
    .map(([code, entry]) => ({ value: code, label: entry.name }));
  // The product the copy is valued at: the one of its rarity, else the set's base printing.
  const inSet = prices.data?.filter((p) => p.setCode === setCode) ?? [];
  const market = inSet.find((p) => p.rarity === form.rarity) ?? inSet[0] ?? null;

  if (autoRarity && knownRarities && detail.data?.card.passcode === form.card?.passcode) {
    setAutoRarity(false);
    const [only] = knownRarities;
    if (knownRarities.length === 1 && only && !form.rarity) set({ rarity: only as CollectionRarity });
  }

  /** Fills the form with a card the photo shows; what the photo does not tell is kept. */
  const takeFromPhoto = (found: PhotoCard, firstEdition: boolean) => {
    set({
      card: { passcode: found.passcode, name: found.name },
      archetype: "",
      set: found.set ?? "",
      rarity: "",
      ...(found.language ? { language: found.language } : {}),
      ...(firstEdition ? { firstEdition: true } : {}),
    });
    setAutoRarity(true);
  };

  const readPhoto = (path: string) => {
    setPhoto(null);
    setPhotoFailure(null);
    setNotAPhoto(null);
    recognize.mutate(
      { path, lang },
      {
        onSuccess: (result) => {
          setPhoto(result);
          const [first] = result.cards;
          if (first) takeFromPhoto(first, result.firstEdition);
        },
        onError: setPhotoFailure,
      },
    );
  };

  const fromPhoto = async () => {
    const path = await pickFileToOpen(
      [{ name: t("form.photo.fileFilter"), extensions: PHOTO_EXTENSIONS }],
      "SDY-FR006.jpg",
    );
    if (path) readPhoto(path);
  };

  // A photo dropped anywhere on the window while the add form is open: the form is modal, so
  // the drop can only be for it. Several files: the first photo among them.
  const drop = (paths: string[]) => {
    if (recognize.isPending) return;
    const path = paths.find(isPhoto);
    if (path) readPhoto(path);
    else {
      setPhoto(null);
      setPhotoFailure(null);
      setNotAPhoto(fileName(paths[0] ?? ""));
    }
  };
  // The listener is registered once and calls the latest `drop`.
  const dropped = useRef(drop);
  useEffect(() => {
    dropped.current = drop;
  });
  useEffect(() => {
    if (editing) return;
    return onFilesDropped({ over: setDragging, drop: (paths) => dropped.current(paths) });
  }, [editing]);
  // The banner speaks of the card in the form; another one picked by hand hides it.
  const fromThePhoto = photo?.cards.find((c) => c.passcode === form.card?.passcode) ?? null;

  const priceCents = Math.round(Number(form.price.replace(",", ".")) * 100);
  const errors = {
    card: !form.card ? (form.card === null && submitted ? t("form.pickFromList") : undefined) : undefined,
    set: submitted && !setCode ? t("form.required") : undefined,
    rarity: submitted && !form.rarity ? t("form.required") : undefined,
    price:
      submitted && (!Number.isFinite(priceCents) || priceCents < 0 || form.price.trim() === "")
        ? t("form.required")
        : undefined,
  };
  const valid =
    form.card &&
    setCode &&
    form.rarity &&
    Number.isFinite(priceCents) &&
    priceCents >= 0 &&
    form.price.trim() !== "" &&
    form.quantity >= 1;
  const pending = add.isPending || update.isPending;

  const payload = (): UpsertCard => ({
    passcode: form.card?.passcode ?? 0,
    name: form.card?.name ?? "",
    language: form.language,
    quantity: form.quantity,
    set: setCode,
    rarity: form.rarity as CollectionRarity,
    firstEdition: form.firstEdition,
    condition: form.condition,
    archetype: form.archetype.trim() || null,
    priceCents,
    comment: form.comment.trim() || null,
  });

  const rememberPreset = () => {
    if (editing) return;
    updateSettings.mutate({
      formPreset: keepPreset
        ? {
            language: form.language,
            quantity: null,
            set: setCode,
            rarity: form.rarity || null,
            condition: form.condition,
            archetype: form.archetype.trim() || null,
            firstEdition: form.firstEdition,
            priceCents,
            comment: null,
          }
        : null,
    });
  };

  const submit = (continuing: boolean) => {
    setSubmitted(true);
    if (!valid || pending) return;
    setFailure(null);
    if (editing) {
      update.mutate(
        { id: target.card.id, version: target.card.version, card: payload() },
        {
          onSuccess: () => {
            notifySuccess(t("form.updated"), {
              action: { label: t("toasts.undo"), onClick: () => undo.mutate() },
            });
            onClose();
          },
          onError: setFailure,
        },
      );
      return;
    }
    const sent = payload();
    add.mutate(sent, {
      onSuccess: (added) => {
        rememberPreset();
        if (fromScan) settleScan.mutate(fromScan.name);
        notifySuccess(
          added.merged
            ? t("form.merged", { name: sent.name, count: added.quantity })
            : t("form.added", { name: sent.name, count: sent.quantity }),
          {
            action: { label: t("toasts.undo"), onClick: () => undo.mutate() },
          },
        );
        if (!continuing) {
          onClose();
          return;
        }
        // From « Photos à valider »: on to the next photo that shows a card.
        const next = fromScan
          ? scanInbox.data?.photos.find(
              (p) => p.name !== fromScan.name && p.recognition && p.recognition.cards.length > 0,
            )
          : undefined;
        if (next?.recognition) {
          openCardForm({ mode: "add", photo: { name: next.name, recognition: next.recognition } });
          return;
        }
        setPhoto(null);
        // Series entry: clear what belongs to this card, keep the rest, back to the name.
        setForm((f) => ({
          ...f,
          card: null,
          quantity: 1,
          comment: "",
          archetype: keepPreset ? f.archetype : "",
        }));
        setSubmitted(false);
        setRank((r) => r + 1);
        requestAnimationFrame(() => nameRef.current?.focus());
      },
      onError: setFailure,
    });
  };

  const conflict = failure ? toCoreError(failure) : null;
  const openConflict = async () => {
    const existingId = conflict?.fields.find((f) => f.path === "existingId")?.value;
    if (!existingId || !form.card) return;
    const [ownership] = await core.getOwnership([form.card.passcode]);
    const row = ownership?.copies.find((c) => c.id === existingId);
    if (row) openCardForm({ mode: "edit", card: row });
  };

  return (
    <SheetContent
      title={editing ? t("form.editTitle") : t("form.addTitle")}
      description={editing ? undefined : t("form.seriesRank", { ordinal: format.ordinal(rank) })}
      onEscapeKeyDown={(e) => {
        if (pending) e.preventDefault();
      }}
      footer={
        <div className="flex flex-col gap-3">
          {!editing && (
            <label className="flex items-start gap-2 text-body">
              <Checkbox
                checked={keepPreset}
                onCheckedChange={(checked) => setKeepPreset(checked === true)}
                className="mt-0.5"
              />
              <span className="flex flex-col">
                {t("form.savePreset")}
                <span className="text-caption text-fg-secondary">{t("form.presetFields")}</span>
              </span>
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {editing && (
              <Button variant="dangerText" onClick={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden className="size-4" />
                {t("form.delete")}
              </Button>
            )}
            <div className="ml-auto flex gap-2">
              <Button variant="text" onClick={onClose} disabled={pending}>
                {t("common.cancel")}
              </Button>
              {editing ? (
                <Button onClick={() => submit(false)} loading={update.isPending}>
                  {update.isPending ? t("form.saving") : t("form.save")}
                </Button>
              ) : (
                <>
                  <Button variant="outlined" onClick={() => submit(false)} loading={add.isPending}>
                    {t("form.add")}
                  </Button>
                  <Button onClick={() => submit(true)} loading={add.isPending}>
                    <Plus aria-hidden className="size-4" />
                    {add.isPending ? t("form.adding") : t("form.addAndContinue")}
                  </Button>
                </>
              )}
            </div>
          </div>
          <p className="flex items-center gap-1 text-caption text-fg-secondary">
            <Kbd>{t("form.keyEnter")}</Kbd> {editing ? t("form.keySave") : t("form.keyAdd")}
            {!editing && (
              <>
                {" · "}
                <Kbd>Ctrl</Kbd>+<Kbd>{t("form.keyEnter")}</Kbd> {t("form.keyAddContinue")}
              </>
            )}
            {" · "}
            <Kbd>{t("form.keyEsc")}</Kbd> {t("form.keyClose")}
          </p>
        </div>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(false);
        }}
        onKeyDown={(e) => {
          // Ctrl+Entrée: add and keep going (series entry).
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !editing) {
            e.preventDefault();
            submit(true);
          }
        }}
      >
        {failure !== null && (
          <Alert
            tone="error"
            title={t("form.saveFailed")}
            action={
              conflict?.code === "CONFLICT_PRINTING" ? (
                <Button size="sm" variant="outlined" onClick={() => void openConflict()}>
                  {t("form.openConflict")}
                </Button>
              ) : (
                <Button size="sm" variant="outlined" onClick={() => submit(false)}>
                  <RotateCw aria-hidden className="size-4" />
                  {t("common.retry")}
                </Button>
              )
            }
          >
            {errorText(failure)}
          </Alert>
        )}

        {preset && !editing && (
          <div className="flex items-center gap-3 rounded-md border border-accent/45 bg-accent/8 p-3">
            <Zap aria-hidden className="size-4 shrink-0 text-accent-text" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="text-body-strong">{t("form.presetTitle")}</span>
              <span className="flex flex-wrap items-center gap-1">
                {preset.language && LANGUAGES.includes(preset.language as Language) && (
                  <LanguageTag language={preset.language as Language} />
                )}
                {preset.set && <span className="font-mono text-code">{preset.set}</span>}
                {preset.condition && CONDITIONS.includes(preset.condition as Condition) && (
                  <ConditionChip condition={preset.condition as Condition} />
                )}
                {preset.firstEdition && <FirstEditionBadge />}
              </span>
            </div>
            <Button
              variant="text"
              size="sm"
              onClick={() => {
                updateSettings.mutate({ formPreset: null });
                setKeepPreset(false);
              }}
            >
              {t("form.presetClear")}
            </Button>
          </div>
        )}

        {!editing && (
          <div className="flex flex-col gap-2">
            <div
              className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border-2 border-dashed p-3 transition-colors",
                dragging ? "border-primary bg-primary/8" : "border-border",
              )}
            >
              <Button
                variant="outlined"
                size="sm"
                onClick={() => void fromPhoto()}
                loading={recognize.isPending}
              >
                <Camera aria-hidden className="size-4" />
                {recognize.isPending ? t("form.photo.reading") : t("form.photo.pick")}
              </Button>
              {dragging ? (
                <span className="text-body-strong">{t("form.photo.dropNow")}</span>
              ) : (
                <span className="text-caption text-fg-secondary">{t("form.photo.pickHint")}</span>
              )}
            </div>
            {notAPhoto && (
              <Alert tone="error" title={t("form.photo.notAPhoto", { name: notAPhoto })}>
                {t("form.photo.notAPhotoHint")}
              </Alert>
            )}
            {photoFailure !== null && (
              <Alert tone="error" title={t("form.photo.failed")}>
                {errorText(photoFailure)}
              </Alert>
            )}
            {photo && photo.cards.length === 0 && (
              <Alert tone="warning" title={t("form.photo.none")}>
                {t("form.photo.noneHint")}
              </Alert>
            )}
            {fromThePhoto && photo && (
              <Alert
                tone="info"
                icon={<ScanText aria-hidden className="size-4 text-primary-text" />}
                title={t("form.photo.found", { name: fromThePhoto.name })}
              >
                <span className="flex flex-col gap-1">
                  <span>
                    {t(
                      fromThePhoto.foundBy === "CODE"
                        ? "form.photo.byCode"
                        : fromThePhoto.foundBy === "NAME"
                          ? "form.photo.byName"
                          : "form.photo.byPasscode",
                    )}
                    {photo.firstEdition && ` · ${t("form.photo.firstEdition")}`}
                    {!fromThePhoto.set && ` · ${t("form.photo.chooseSet")}`}
                  </span>
                  {photo.cards.length > 1 && (
                    <span className="flex flex-wrap items-center gap-1">
                      {t("form.photo.others")}
                      {photo.cards
                        .filter((c) => c !== fromThePhoto)
                        .map((c) => (
                          <Button
                            key={c.passcode}
                            variant="text"
                            size="sm"
                            onClick={() => takeFromPhoto(c, photo.firstEdition)}
                          >
                            {c.name}
                          </Button>
                        ))}
                    </span>
                  )}
                </span>
              </Alert>
            )}
          </div>
        )}

        <Field label={t("form.name")} required error={errors.card}>
          {({ id, describedBy, invalid }) => (
            <CardNameField
              ref={nameRef}
              id={id}
              lang={lang}
              value={form.card}
              invalid={invalid}
              describedBy={describedBy}
              onPick={(card) =>
                set({
                  card: { passcode: card.passcode, name: card.name },
                  archetype: editing ? form.archetype : "",
                })
              }
              onClear={() => set({ card: null })}
            />
          )}
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t("form.language")}>
            {({ id }) => (
              <Select<Language>
                id={id}
                value={form.language}
                onValueChange={(language) => set({ language })}
                options={LANGUAGES.map((l) => ({
                  value: l,
                  textValue: t(`languages.${l}`),
                  label: (
                    <span className="inline-flex items-center gap-2">
                      <img src={FLAG[l]} alt="" className="h-2.75 w-4 rounded-xs" />
                      {l} · {t(`languages.${l}`)}
                    </span>
                  ),
                }))}
              />
            )}
          </Field>
          <Field
            label={t("form.set")}
            required
            error={errors.set}
            hint={
              setCode && form.card && printingSets.size > 0 && !printingSets.has(setCode)
                ? t("form.setFree")
                : printingSets.get(setCode)?.name
            }
          >
            {({ id, describedBy, invalid }) => (
              <SuggestInput
                id={id}
                value={form.set}
                onChange={(next) => set({ set: next.toUpperCase() })}
                suggestions={setSuggestions}
                label={t("form.set")}
                toggleLabel={printingSets.size ? t("form.showSets") : undefined}
                invalid={invalid}
                describedBy={describedBy}
                maxLength={8}
                placeholder={t("form.setPlaceholder")}
              />
            )}
          </Field>
        </div>

        <Field
          label={t("form.rarity")}
          required
          error={errors.rarity}
          hint={knownRarities?.length ? t("form.rarityHintSet", { set: setCode }) : t("form.rarityHintAll")}
        >
          {() =>
            rarityOptions.length <= 8 ? (
              <SegmentedGroup<CollectionRarity>
                label={t("form.rarity")}
                value={form.rarity as CollectionRarity}
                onValueChange={(rarity) => set({ rarity })}
                className="flex-wrap"
                options={rarityOptions.map((r) => ({
                  value: r,
                  label: t(`rarities.${r}`),
                }))}
              />
            ) : (
              <Select<CollectionRarity>
                label={t("form.rarity")}
                value={form.rarity || undefined}
                onValueChange={(rarity) => set({ rarity })}
                placeholder={t("form.rarity")}
                options={rarityOptions.map((r) => ({
                  value: r,
                  label: t(`rarities.${r}`),
                }))}
              />
            )
          }
        </Field>

        <Field label={t("form.condition")} hint={t(`conditions.${form.condition}`)}>
          {() => (
            <div role="radiogroup" aria-label={t("form.condition")} className="grid grid-cols-7 gap-1.5">
              {CONDITIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={form.condition === c}
                  title={t(`conditions.${c}`)}
                  onClick={() => set({ condition: c })}
                  className={cn(
                    "flex h-control-lg flex-col items-center justify-center rounded-sm border text-body-strong",
                    form.condition === c
                      ? "border-border-active bg-primary/15"
                      : "border-border hover:bg-surface-hover",
                  )}
                >
                  <span className="inline-flex items-center gap-1">
                    <span aria-hidden className={cn("size-2 rounded-full", CONDITION_DOT[c])} />
                    {c}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Field>

        <Field label={t("form.archetype")}>
          {({ id }) => (
            <Input
              id={id}
              maxLength={100}
              value={form.archetype}
              onChange={(e) => set({ archetype: e.target.value })}
            />
          )}
        </Field>

        <div className="grid grid-cols-3 gap-3">
          <Field label={t("form.quantity")}>
            {({ id }) => (
              <div className="flex h-control-md items-center rounded-sm border border-border bg-field">
                <button
                  type="button"
                  aria-label={t("form.decrease")}
                  disabled={form.quantity <= 1}
                  onClick={() => set({ quantity: form.quantity - 1 })}
                  className="px-2 text-fg-secondary disabled:opacity-40"
                >
                  <Minus aria-hidden className="size-4" />
                </button>
                <input
                  id={id}
                  inputMode="numeric"
                  value={form.quantity}
                  onChange={(e) => set({ quantity: Math.max(1, Number.parseInt(e.target.value, 10) || 1) })}
                  className="w-full min-w-0 bg-transparent text-center text-body-strong tabular-nums outline-none"
                />
                <button
                  type="button"
                  aria-label={t("form.increase")}
                  onClick={() => set({ quantity: form.quantity + 1 })}
                  className="px-2 text-fg-secondary"
                >
                  <Plus aria-hidden className="size-4" />
                </button>
              </div>
            )}
          </Field>
          <Field label={t("form.price")} required error={errors.price}>
            {({ id, invalid, describedBy }) => (
              <div className="relative">
                <Input
                  id={id}
                  inputMode="decimal"
                  aria-invalid={invalid}
                  aria-describedby={describedBy}
                  value={form.price}
                  onChange={(e) => set({ price: e.target.value })}
                  onBlur={() =>
                    Number.isFinite(priceCents) &&
                    form.price.trim() !== "" &&
                    set({ price: priceText(priceCents) })
                  }
                  className="pr-8 tabular-nums"
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-fg-secondary"
                >
                  €
                </span>
              </div>
            )}
          </Field>
          <Field label={t("form.firstEdition")}>
            {({ id }) => (
              <div className="flex h-control-md items-center justify-between gap-2 rounded-sm border border-border bg-field px-3">
                <span className="text-body text-fg-secondary">
                  {form.firstEdition ? t("form.yes") : t("form.no")}
                </span>
                <Switch
                  id={id}
                  checked={form.firstEdition}
                  onCheckedChange={(firstEdition) => set({ firstEdition })}
                />
              </div>
            )}
          </Field>
        </div>
        {market?.trendCents != null && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-caption text-fg-secondary">
              {t("form.market", { price: format.money(market.trendCents) })}
            </span>
            <Button
              variant="text"
              size="sm"
              onClick={() => set({ price: priceText(market.trendCents ?? 0) })}
            >
              <Zap aria-hidden className="size-4" />
              {t("form.useMarket")}
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-caption text-fg-secondary">{t("form.quickPrice")}</span>
          {QUICK_PRICES.map((cents) => (
            <button
              key={cents}
              type="button"
              aria-pressed={priceCents === cents}
              onClick={() => set({ price: priceText(cents) })}
              className={cn(
                "h-6 rounded-full border px-2 text-caption tabular-nums",
                priceCents === cents
                  ? "border-primary/45 bg-primary/15 text-primary-text"
                  : "border-border text-fg-secondary hover:bg-surface-hover",
              )}
            >
              {format.money(cents)}
            </button>
          ))}
        </div>

        <Field label={t("form.comment")}>
          {({ id }) => (
            <Textarea
              id={id}
              maxLength={100}
              value={form.comment}
              onChange={(e) => set({ comment: e.target.value })}
            />
          )}
        </Field>
        {/* Enter in a field submits; the visible buttons say what it does. */}
        <button type="submit" className="hidden" tabIndex={-1} aria-hidden />
      </form>

      {editing && (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t("form.deleteConfirm")}
          confirmLabel={t("common.delete")}
          pending={remove.isPending}
          onConfirm={() =>
            remove.mutate(target.card.id, {
              onSuccess: () => {
                setConfirmDelete(false);
                notifySuccess(t("form.deleted"), {
                  action: { label: t("toasts.undo"), onClick: () => undo.mutate() },
                });
                onClose();
              },
            })
          }
        >
          {t("form.deleteConfirmBody")}
        </ConfirmDialog>
      )}
    </SheetContent>
  );
}
