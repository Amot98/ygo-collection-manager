import { History, Search, X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { Kbd, Spinner } from "@/components/ui/misc";
import { useSearchHistory } from "@/components/layout/searchHistory";

/**
 * The top bar's search: published after a pause (800 ms under three characters, 300 ms beyond), with a spinner while results load and a button to clear it. Ctrl/Cmd+K focuses it from
 * anywhere but an open dialog (which keeps the focus to itself). While it is focused and empty, a
 * panel shows under it until Escape: the space's recent searches (`historySpace`; ↓ goes into the
 * list, each one searched again or forgotten in one click) and `hint` (the search syntax).
 * A search is remembered on Enter, and when the focus leaves the field or the field is cleared.
 */
export function SearchField({
  value,
  onSearch,
  placeholder,
  busy = false,
  disabled = false,
  hint,
  historySpace,
}: {
  value: string;
  onSearch: (value: string) => void;
  placeholder: string;
  busy?: boolean;
  disabled?: boolean;
  hint?: ReactNode;
  /** Where recent searches are kept (one list per space); none without it. */
  historySpace?: string;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(value);
  const published = useRef(value);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const hintId = useId();
  const historyId = useId();
  const [focused, setFocused] = useState(false);
  const [panelDismissed, setPanelDismissed] = useState(false);
  const recent = useSearchHistory(historySpace);
  const history = recent.history;
  const showPanel = (Boolean(hint) || history.length > 0) && focused && !panelDismissed && !text && !disabled;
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

  const keep = recent.remember;

  const searchAgain = (query: string) => {
    setText(query);
    published.current = query;
    onSearch(query);
    keep(query);
    input.current?.focus();
  };

  /** The recent searches' own buttons, in order: ↑ / ↓ move between them. */
  const entries = () => Array.from(list.current?.querySelectorAll<HTMLElement>("[data-recent]") ?? []);

  const onListKeyDown = (e: ReactKeyboardEvent) => {
    const buttons = entries();
    const row = (e.target as HTMLElement).closest("li");
    const at = buttons.findIndex((b) => b.closest("li") === row);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = at + (e.key === "ArrowDown" ? 1 : -1);
      if (next < 0) input.current?.focus();
      else buttons[Math.min(next, buttons.length - 1)]?.focus();
    }
  };

  return (
    <div
      role="search"
      className="relative w-full max-w-search"
      onFocus={() => {
        if (!focused) setPanelDismissed(false);
        setFocused(true);
      }}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setFocused(false);
        keep(text);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && showPanel) {
          e.preventDefault();
          setPanelDismissed(true);
          input.current?.focus();
        }
      }}
    >
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-secondary"
      />
      <input
        ref={input}
        type="search"
        aria-label={placeholder}
        aria-keyshortcuts="Control+K"
        aria-describedby={showPanel && hint ? hintId : undefined}
        placeholder={placeholder}
        disabled={disabled}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            published.current = text;
            onSearch(text);
            keep(text);
          }
          if (e.key === "ArrowDown" && showPanel && history.length > 0) {
            e.preventDefault();
            entries()[0]?.focus();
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
              keep(text);
              setText("");
              published.current = "";
              onSearch("");
              input.current?.focus();
            }}
            className="rounded-sm p-1 text-fg-secondary hover:bg-surface-hover hover:text-fg"
          >
            <X aria-hidden className="size-4" />
          </button>
        )}
      </span>
      {showPanel && (
        <div className="absolute top-full left-0 z-50 mt-1 flex w-full flex-col gap-3 rounded-md border border-border bg-surface-elevated p-3 shadow-e2">
          {history.length > 0 && (
            <section aria-labelledby={historyId} className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <p id={historyId} className="text-caption text-fg-secondary">
                  {t("searchHistory.title")}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    recent.clear();
                    input.current?.focus();
                  }}
                  className="rounded-sm px-1 text-caption text-fg-secondary hover:bg-surface-hover hover:text-fg"
                >
                  {t("searchHistory.clear")}
                </button>
              </div>
              <ul ref={list} onKeyDown={onListKeyDown} className="-mx-1 flex flex-col">
                {history.map((query, index) => (
                  <li key={query} className="group flex items-center rounded-sm hover:bg-surface-hover">
                    <button
                      type="button"
                      data-recent
                      aria-label={t("searchHistory.again", { query })}
                      onClick={() => searchAgain(query)}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-sm px-1.5 py-1 text-left text-body text-fg"
                    >
                      <History aria-hidden className="size-4 shrink-0 text-fg-secondary" />
                      <span className="truncate">{query}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={t("searchHistory.forget", { query })}
                      onClick={() => {
                        recent.forget(query);
                        const rest = entries().filter((b) => b.textContent !== query);
                        (rest[Math.min(index, rest.length - 1)] ?? input.current)?.focus();
                      }}
                      className="mr-1 rounded-sm p-1 text-fg-secondary hover:bg-surface-hover hover:text-fg"
                    >
                      <X aria-hidden className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {hint && <div id={hintId}>{hint}</div>}
        </div>
      )}
    </div>
  );
}
