import * as CollapsiblePrimitive from "@radix-ui/react-collapsible";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ThemeMode } from "@/bindings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { hexInput } from "@/features/settings/themes/input";
import { cn } from "@/lib/cn";
import {
  derivePalette,
  getToken,
  normalizeHex,
  TOKEN_GROUPS,
  type Mode,
  type ThemeSeeds,
  type TokenGroup,
} from "@/theme/derive";

/**
 * « Réglages avancés », closed by default: every theme token of the derived palette, per mode,
 * with its computed value and a field to retouch it. A retouched token counts in the overrides
 * the core stores; « Réinitialiser » gives it back to the derivation.
 */
export function AdvancedTokens({
  seeds,
  overrides,
  mode,
  onModeChange,
  onChange,
}: {
  seeds: ThemeSeeds;
  overrides: Record<Mode, Record<string, string>>;
  /** The mode retouched, the preview's: what is changed is what is seen. */
  mode: ThemeMode;
  onModeChange: (mode: ThemeMode) => void;
  onChange: (mode: Mode, token: string, text: string | null) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const computed = derivePalette(seeds, mode);
  const count = Object.keys(overrides.dark).length + Object.keys(overrides.light).length;

  return (
    <CollapsiblePrimitive.Root open={open} onOpenChange={setOpen} className="flex flex-col gap-3">
      <CollapsiblePrimitive.Trigger asChild>
        <button
          type="button"
          className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-left hover:bg-surface-hover"
        >
          <span className="flex flex-col">
            <span className="text-body-strong">
              {t("themeEditor.advanced")}
              {count > 0 && <span className="text-fg-secondary"> · {count}</span>}
            </span>
            <span className="text-caption text-fg-secondary">{t("themeEditor.advancedHint")}</span>
          </span>
          <ChevronDown
            aria-hidden
            className={cn("size-4 shrink-0 text-fg-secondary transition-transform", open && "rotate-180")}
          />
        </button>
      </CollapsiblePrimitive.Trigger>
      <CollapsiblePrimitive.Content className="flex flex-col gap-4">
        <SegmentedGroup<ThemeMode>
          label={t("themeEditor.advancedMode")}
          value={mode}
          onValueChange={onModeChange}
          options={[
            { value: "dark", label: t("modes.dark") },
            { value: "light", label: t("modes.light") },
          ]}
          className="self-start"
        />
        {(Object.keys(TOKEN_GROUPS) as TokenGroup[]).map((group) => (
          <fieldset key={group} className="flex flex-col gap-2">
            <legend className="pb-1 text-overline text-fg-secondary uppercase">
              {t(`themeEditor.groups.${group}`)}
            </legend>
            {TOKEN_GROUPS[group].map((token) => {
              const value = getToken(computed, token);
              const text = overrides[mode][token];
              const invalid =
                text !== undefined && text !== "" && !(text.startsWith("#") && normalizeHex(text));
              const effective = (text && !invalid && normalizeHex(text)) || value;
              return (
                <div key={token} className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="size-6 shrink-0 rounded-sm border border-border"
                    style={{ backgroundColor: effective }} /* style-check: allow — the token's colour */
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-mono text-caption">{token}</span>
                    <span className="font-mono text-caption text-fg-secondary">
                      {t("themeEditor.computed", { value })}
                    </span>
                  </span>
                  <Input
                    value={text ?? ""}
                    placeholder={value}
                    maxLength={7}
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={t("themeEditor.override", { token })}
                    aria-invalid={invalid}
                    onChange={(event) => {
                      const next = hexInput(event.target.value);
                      onChange(mode, token, next === "" ? null : next);
                    }}
                    className="h-control-sm w-28 shrink-0 font-mono"
                  />
                  {text !== undefined ? (
                    <Button
                      variant="text"
                      size="sm"
                      aria-label={t("themeEditor.resetToken", { token })}
                      onClick={() => onChange(mode, token, null)}
                      className="w-28 shrink-0"
                    >
                      {t("common.reset")}
                    </Button>
                  ) : (
                    <span className="w-28 shrink-0" />
                  )}
                </div>
              );
            })}
          </fieldset>
        ))}
      </CollapsiblePrimitive.Content>
    </CollapsiblePrimitive.Root>
  );
}
