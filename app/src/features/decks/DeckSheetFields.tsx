import { useTranslation } from "react-i18next";
import type { DeckSheetLanguage, DeckSheetPlayer, FieldError } from "@/bindings";
import { Field, Input } from "@/components/ui/field";
import { Select } from "@/components/ui/select";

/** What the export dialog's « Feuille de tournoi » asks: the sheet, the player, the event. */
export type DeckSheetForm = {
  language: DeckSheetLanguage;
  player: DeckSheetPlayer;
  event: string;
  date: string;
};

/**
 * The fields of the sheet: the player (remembered), then what only one of the two sheets asks —
 * the country on the French one, the event and its date on the English one. `errors` are the
 * core's refusals, shown under the field they name.
 */
export function DeckSheetFields({
  value,
  onChange,
  errors,
}: {
  value: DeckSheetForm;
  onChange: (value: DeckSheetForm) => void;
  errors: FieldError[];
}) {
  const { t } = useTranslation();
  const errorOf = (path: string) => {
    const error = errors.find((e) => e.path === path);
    if (!error) return undefined;
    if (path === "player.playerId") return t("decks.sheet.errors.playerId", { max: error.value });
    if (path === "date") return t("decks.sheet.errors.date");
    return t("decks.sheet.errors.too_long", { max: error.value });
  };
  const player = (key: keyof DeckSheetPlayer, text: string) =>
    onChange({ ...value, player: { ...value.player, [key]: text } });
  const text = (
    key: keyof DeckSheetPlayer,
    label: string,
    extra: { inputMode?: "numeric"; maxLength?: number } = {},
  ) => (
    <Field label={label} error={errorOf(`player.${key}`)}>
      {({ id, describedBy, invalid }) => (
        <Input
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={value.player[key]}
          onChange={(e) => player(key, e.target.value)}
          autoComplete="off"
          {...extra}
        />
      )}
    </Field>
  );

  return (
    <div className="flex flex-col gap-4">
      <Field label={t("decks.sheet.language")} hint={t("decks.sheet.languageHint")}>
        {({ id }) => (
          <Select<DeckSheetLanguage>
            id={id}
            value={value.language}
            onValueChange={(language) => onChange({ ...value, language })}
            options={(["fr", "en"] as const).map((language) => ({
              value: language,
              label: t(`decks.sheet.languages.${language}`),
            }))}
          />
        )}
      </Field>
      <fieldset className="flex flex-col gap-3">
        <legend className="text-body-strong">{t("decks.sheet.player")}</legend>
        <p className="text-caption text-fg-secondary">{t("decks.sheet.playerHint")}</p>
        <div className="grid grid-cols-2 gap-3">
          {text("firstName", t("decks.sheet.firstName"))}
          {text("lastName", t("decks.sheet.lastName"))}
          {text("playerId", t("decks.sheet.playerId"), { inputMode: "numeric", maxLength: 10 })}
          {value.language === "fr" && text("country", t("decks.sheet.country"))}
        </div>
      </fieldset>
      {value.language === "en" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("decks.sheet.event")} error={errorOf("event")}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={value.event}
                onChange={(e) => onChange({ ...value, event: e.target.value })}
                autoComplete="off"
              />
            )}
          </Field>
          <Field label={t("decks.sheet.date")} error={errorOf("date")}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                type="date"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={value.date}
                onChange={(e) => onChange({ ...value, date: e.target.value })}
              />
            )}
          </Field>
        </div>
      )}
    </div>
  );
}
