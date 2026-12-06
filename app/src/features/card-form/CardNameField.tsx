import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Command } from "cmdk";
import { Check, Search } from "lucide-react";
import { forwardRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CardLanguage, CardSuggestion_Serialize as CardSuggestion } from "@/bindings";
import { useAutocomplete } from "@/api/queries";
import { CardThumb } from "@/components/domain/CardThumb";
import { Spinner } from "@/components/ui/misc";
import { cn } from "@/lib/cn";

export type PickedCard = { passcode: number; name: string };

/** The typed text with the matching start of each word in bold. */
function Highlight({ text, query }: { text: string; query: string }) {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  if (!words.length) return <>{text}</>;
  return (
    <>
      {text.split(/(\s+)/).map((part, i) => {
        const word = words.find((w) => part.toLowerCase().startsWith(w));
        return word ? (
          <span key={i}>
            <strong className="text-primary-text">{part.slice(0, word.length)}</strong>
            {part.slice(word.length)}
          </span>
        ) : (
          <span key={i}>{part}</span>
        );
      })}
    </>
  );
}

/**
 * The card name: an autocomplete over the catalogue in which a card **must** be picked (free text
 * is refused). Options show the artwork, the name with the match highlighted, type ·
 * attribute · printings, and whether it is owned.
 */
export const CardNameField = forwardRef<
  HTMLInputElement,
  {
    id: string;
    value: PickedCard | null;
    onPick: (card: CardSuggestion) => void;
    onClear: () => void;
    lang: CardLanguage;
    invalid: boolean;
    describedBy?: string;
  }
>(function CardNameField({ id, value, onPick, onClear, lang, invalid, describedBy }, ref) {
  const { t } = useTranslation();
  const [text, setText] = useState(value?.name ?? "");
  const [open, setOpen] = useState(false);
  const [previous, setPrevious] = useState(value);
  if (previous !== value) {
    setPrevious(value);
    setText(value?.name ?? "");
  }
  const suggestions = useAutocomplete(text, lang);
  const items = suggestions.data ?? [];

  return (
    <PopoverPrimitive.Root open={open && text.trim().length >= 2} onOpenChange={setOpen}>
      <Command shouldFilter={false} label={t("form.name")} className="relative">
        <PopoverPrimitive.Anchor asChild>
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-secondary"
            />
            <Command.Input
              ref={ref}
              id={id}
              value={text}
              onValueChange={(next) => {
                setText(next);
                setOpen(true);
                if (value && next !== value.name) onClear();
              }}
              onFocus={() => setOpen(true)}
              aria-invalid={invalid}
              aria-describedby={describedBy}
              placeholder={t("form.namePlaceholder")}
              className="h-control-md w-full rounded-sm border border-border bg-field pr-28 pl-9 text-body text-fg placeholder:text-fg-disabled focus-visible:border-border-active aria-[invalid=true]:border-error"
            />
            <span className="absolute top-1/2 right-3 flex -translate-y-1/2 items-center gap-1 text-caption">
              {suggestions.isFetching && <Spinner className="text-fg-secondary" />}
              {value && (
                <span className="flex items-center gap-1 text-success">
                  <Check aria-hidden className="size-3.5" />
                  {t("form.inCatalogue")}
                </span>
              )}
            </span>
          </div>
        </PopoverPrimitive.Anchor>
        {/* Kept mounted while closed: the input's aria-controls must name a list that exists. */}
        <PopoverPrimitive.Portal forceMount>
          <PopoverPrimitive.Content
            forceMount
            align="start"
            sideOffset={4}
            onOpenAutoFocus={(e) => e.preventDefault()}
            className="z-50 w-[var(--radix-popover-trigger-width)] min-w-96 rounded-md border border-border bg-surface-elevated shadow-e2 data-[state=closed]:hidden"
          >
            <Command.List className="max-h-80 overflow-y-auto p-1">
              {!suggestions.isFetching && items.length === 0 && (
                <Command.Empty className="px-2 py-3 text-caption text-fg-secondary">
                  {t("form.noSuggestion")}
                </Command.Empty>
              )}
              {items.map((card) => (
                <Command.Item
                  key={card.passcode}
                  value={String(card.passcode)}
                  onSelect={() => {
                    onPick(card);
                    setText(card.name);
                    setOpen(false);
                  }}
                  className="flex cursor-pointer items-center gap-3 rounded-sm px-2 py-1.5 data-[selected=true]:bg-surface-hover"
                >
                  <CardThumb passcode={card.passcode} name={card.name} frame={card.frame} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-body">
                      <Highlight text={card.name} query={text} />
                    </span>
                    <span className="truncate text-caption text-fg-secondary">
                      {[
                        card.cardType && t(`types.${card.cardType}`),
                        card.attribute && t(`attributes.${card.attribute}`),
                        t("form.printings", { count: card.printingsCount }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {card.owned > 0 && (
                    <span className={cn("shrink-0 text-caption text-success")}>
                      {t("form.owned", { count: card.owned })}
                    </span>
                  )}
                </Command.Item>
              ))}
            </Command.List>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </Command>
    </PopoverPrimitive.Root>
  );
});
