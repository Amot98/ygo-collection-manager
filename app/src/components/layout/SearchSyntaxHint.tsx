import { useTranslation } from "react-i18next";

/**
 * The search syntax, an example per rule (`crates/ygo-core/src/search_syntax.rs`): the hint
 * `SearchField` shows under the top bar's search. The Database adds its exact-name rule.
 */
export function SearchSyntaxHint({ exactName = false }: { exactName?: boolean }) {
  const { t } = useTranslation();
  const rows = [
    ["searchHelp.wordsExample", "searchHelp.words"],
    ["searchHelp.orExample", "searchHelp.or"],
    ["searchHelp.phraseExample", "searchHelp.phrase"],
    ["searchHelp.excludeExample", "searchHelp.exclude"],
    ...(exactName ? [["searchHelp.exactExample", "searchHelp.exact"]] : []),
    ["searchHelp.passcodeExample", "searchHelp.passcode"],
  ] as const;
  return (
    <>
      <p className="mb-2 text-caption text-fg-secondary">{t("searchHelp.title")}</p>
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1.5">
        {rows.map(([example, meaning]) => (
          <div key={example} className="contents">
            <dt>
              <code className="rounded-sm bg-surface-sunken px-1.5 font-mono text-code text-fg">
                {t(example)}
              </code>
            </dt>
            <dd className="text-caption text-fg-secondary">{t(meaning)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
