import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Kbd, Spinner } from "@/components/ui/misc";

/**
 * The top bar's search: published after a pause (800 ms under three characters, 300 ms beyond), with a spinner while results load and a button to clear it. Ctrl/Cmd+K focuses it from
 * anywhere but an open dialog (which keeps the focus to itself).
 */
export function SearchField({
  value,
  onSearch,
  placeholder,
  busy = false,
  disabled = false,
}: {
  value: string;
  onSearch: (value: string) => void;
  placeholder: string;
  busy?: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(value);
  const published = useRef(value);
  const input = useRef<HTMLInputElement>(null);
  const [previous, setPrevious] = useState(value);
  if (previous !== value) {
    // The route changed it (a chip link, « effacer la recherche »): follow.
    setPrevious(value);
    setText(value);
  }

  useEffect(() => {
    if (text === published.current) return;
    const delay = text.trim().length < 3 ? 800 : 300;
    const timer = setTimeout(() => {
      published.current = text;
      onSearch(text);
    }, delay);
    return () => clearTimeout(timer);
  }, [text, onSearch]);

  useEffect(() => {
    published.current = value;
  }, [value]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      if (disabled || document.querySelector("[role=dialog][data-state=open]")) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [disabled]);

  return (
    <div role="search" className="relative w-full max-w-search">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-secondary"
      />
      <input
        ref={input}
        type="search"
        aria-label={placeholder}
        aria-keyshortcuts="Control+K"
        placeholder={placeholder}
        disabled={disabled}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            published.current = text;
            onSearch(text);
          }
        }}
        className="h-control-lg w-full rounded-md border border-border bg-field pr-24 pl-10 text-body text-fg placeholder:text-fg-disabled focus-visible:border-border-active disabled:opacity-50 [&::-webkit-search-cancel-button]:hidden"
      />
      <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
        {busy && <Spinner className="text-fg-secondary" />}
        {!text && !disabled && (
          <span aria-hidden className="pointer-events-none flex items-center gap-0.5 pr-1">
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </span>
        )}
        {text && (
          <button
            type="button"
            aria-label={t("topbar.clearSearch")}
            onClick={() => {
              setText("");
              published.current = "";
              onSearch("");
            }}
            className="rounded-sm p-1 text-fg-secondary hover:bg-surface-hover hover:text-fg"
          >
            <X aria-hidden className="size-4" />
          </button>
        )}
      </span>
    </div>
  );
}
