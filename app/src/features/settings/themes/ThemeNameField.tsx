import { useTranslation } from "react-i18next";
import { Field, Input } from "@/components/ui/field";
import type { ThemeNameError } from "@/features/settings/themes/input";
import { THEME_NAME_MAX } from "@/theme/themes";

/** The theme's name: required, 32 characters at most (typing stops there), with a counter. */
export function ThemeNameField({
  value,
  onChange,
  error,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  error: ThemeNameError | null;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const count = [...value].length;
  return (
    <Field
      label={t("themeEditor.name")}
      required
      hint={t("themeEditor.nameHint")}
      error={error ? t(`themeEditor.${error}`) : undefined}
    >
      {({ id, describedBy, invalid }) => (
        <div className="relative">
          <Input
            id={id}
            value={value}
            maxLength={THEME_NAME_MAX}
            placeholder={t("themeEditor.namePlaceholder")}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            aria-required
            autoFocus={autoFocus}
            autoComplete="off"
            className="pr-16"
            onChange={(event) => onChange(event.target.value)}
          />
          <span
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-caption text-fg-secondary tabular-nums"
            aria-hidden
          >
            {count}/{THEME_NAME_MAX}
          </span>
          <span className="sr-only" aria-live="polite">
            {count >= THEME_NAME_MAX ? t("themeEditor.nameCount", { count, max: THEME_NAME_MAX }) : ""}
          </span>
        </div>
      )}
    </Field>
  );
}
