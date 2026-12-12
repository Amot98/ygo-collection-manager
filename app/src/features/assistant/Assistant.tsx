import { Sparkles, TextSearch, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ReadPart_Serialize as ReadPart, SearchReading_Serialize as SearchReading } from "@/bindings";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { describe } from "@/features/assistant/describe";
import type { Example } from "@/features/assistant/examples";
import { useFormat } from "@/lib/format";

/**
 * The search assistant (docs/DESIGN.md › Assistant): a request in everyday words, apart from the
 * search bar, which still searches a name. `onAsk(undefined)` clears the request.
 */
export function AssistantDialog({
  open,
  onOpenChange,
  value,
  onAsk,
  examples,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string | undefined;
  onAsk: (ask: string | undefined) => void;
  examples: readonly Example[];
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(value ?? "");
  const [shown, setShown] = useState(open);
  if (shown !== open) {
    // Opened again: start from the request in force.
    setShown(open);
    if (open) setText(value ?? "");
  }
  const ask = (request: string) => {
    onAsk(request.trim() || undefined);
    onOpenChange(false);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    ask(text);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t("assistant.title")}
        description={t("assistant.description")}
        footer={
          <>
            {value && (
              <Button variant="text" className="mr-auto" onClick={() => ask("")}>
                {t("assistant.clear")}
              </Button>
            )}
            <Button variant="text" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form="assistant-request">
              {t("assistant.submit")}
            </Button>
          </>
        }
      >
        <form id="assistant-request" onSubmit={submit} className="flex flex-col gap-4">
          <Field label={t("assistant.label")}>
            {({ id }) => (
              <Input
                id={id}
                autoFocus
                maxLength={200}
                placeholder={t("assistant.placeholder")}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            )}
          </Field>
          <section className="flex flex-col gap-2">
            <h3 className="text-overline text-fg-secondary uppercase">{t("assistant.examples")}</h3>
            <ul className="flex flex-wrap gap-1.5">
              {examples.map((key) => {
                const example = t(`assistant.${key}`);
                return (
                  <li key={key}>
                    <button
                      type="button"
                      aria-label={t("assistant.useExample", { example })}
                      onClick={() => ask(example)}
                      className="inline-flex h-control-sm items-center rounded-full border border-border px-3 font-mono text-code text-fg hover:bg-surface-hover"
                    >
                      {example}
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="text-caption text-fg-secondary">{t("assistant.rules")}</p>
          </section>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Beside the search bar: opens the assistant, and says when a request is in force. */
export function AssistantButton({
  value,
  onAsk,
  examples,
  disabled = false,
}: {
  value: string | undefined;
  onAsk: (ask: string | undefined) => void;
  examples: readonly Example[];
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="lg"
        variant={value ? "tonal" : "outlined"}
        aria-haspopup="dialog"
        title={value ? t("assistant.asked", { ask: value }) : t("assistant.buttonHint")}
        disabled={disabled}
        onClick={() => setOpen(true)}
        className="shrink-0 px-4"
      >
        <Sparkles aria-hidden className="size-4" />
        {t("assistant.button")}
      </Button>
      <AssistantDialog open={open} onOpenChange={setOpen} value={value} onAsk={onAsk} examples={examples} />
    </>
  );
}

/**
 * What the assistant understood of the request in force: one chip per part, each correctable
 * (searched in names only, or removed) — the core writes the corrected request.
 */
export function AssistantReading({
  ask,
  reading,
  onAsk,
  examples,
  elsewhere,
}: {
  ask: string;
  reading: SearchReading | null | undefined;
  onAsk: (ask: string | undefined) => void;
  examples: readonly Example[];
  /** Where what does not apply here does: the same request in the other space. */
  elsewhere?: { label: string; open: () => void };
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const [editing, setEditing] = useState(false);
  const either = reading?.parts.some((p) => !p.onlyFilter) ?? false;
  return (
    <section
      aria-label={t("assistant.region")}
      className="flex flex-col gap-2 rounded-md border border-primary/45 bg-paper px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles aria-hidden className="size-4 text-primary-text" />
        <span className="min-w-0 flex-1 truncate text-body-strong">{t("assistant.asked", { ask })}</span>
        <Button variant="text" size="sm" onClick={() => setEditing(true)}>
          {t("assistant.edit")}
        </Button>
        <Button variant="text" size="sm" onClick={() => onAsk(undefined)}>
          <X aria-hidden className="size-4" />
          {t("assistant.clear")}
        </Button>
      </div>
      {reading && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-caption text-fg-secondary">{t("assistant.understood")}</span>
          {reading.parts.length === 0 && (
            <span className="text-caption text-fg-secondary">{t("assistant.nothing")}</span>
          )}
          {reading.parts.map((part) => (
            <PartChip key={`${part.text}-${part.filter.kind}`} part={part} onAsk={onAsk} />
          ))}
          {reading.parts.length > 0 && reading.name && (
            <span className="inline-flex h-control-sm items-center rounded-full border border-border px-3 text-body-strong">
              {t("filters.chip", { label: t("assistant.name"), value: reading.name })}
            </span>
          )}
          {reading.elsewhere.map((part) => (
            <span
              key={part.text}
              className="inline-flex h-control-sm items-center rounded-full border border-dashed border-border px-3 text-caption text-fg-secondary"
            >
              {t("assistant.elsewhere", {
                text: t("filters.chip", describe(part.filter, t, format)),
              })}
            </span>
          ))}
          {elsewhere && reading.elsewhere.length > 0 && (
            <Button variant="text" size="sm" onClick={elsewhere.open}>
              {elsewhere.label}
            </Button>
          )}
        </div>
      )}
      {reading && reading.unread.length > 0 && (
        <p className="text-caption text-fg-secondary">
          {t("assistant.unread", {
            list: reading.unread.map((u) => t("assistant.quoted", { text: u })).join(", "),
          })}
        </p>
      )}
      {either && <p className="text-caption text-fg-secondary">{t("assistant.alsoNames")}</p>}
      <AssistantDialog
        open={editing}
        onOpenChange={setEditing}
        value={ask}
        onAsk={onAsk}
        examples={examples}
      />
    </section>
  );
}

function PartChip({ part, onAsk }: { part: ReadPart; onAsk: (ask: string | undefined) => void }) {
  const { t } = useTranslation();
  const format = useFormat();
  const text = t("filters.chip", describe(part.filter, t, format));
  const action = "rounded-full p-1 text-primary-text hover:bg-primary/22";
  return (
    <span
      title={part.text}
      className="inline-flex h-control-sm items-center gap-0.5 rounded-full border border-primary/45 bg-primary/15 pr-1 pl-3 text-body-strong text-primary-text"
    >
      <span className="max-w-64 truncate">{text}</span>
      {part.asName != null && (
        <button
          type="button"
          aria-label={t("assistant.asName", { text: part.text })}
          title={t("assistant.asName", { text: part.text })}
          onClick={() => onAsk(part.asName ?? undefined)}
          className={action}
        >
          <TextSearch aria-hidden className="size-3.5" />
        </button>
      )}
      <button
        type="button"
        aria-label={t("assistant.remove", { text: part.text })}
        title={t("assistant.remove", { text: part.text })}
        onClick={() => onAsk(part.without || undefined)}
        className={action}
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </span>
  );
}
