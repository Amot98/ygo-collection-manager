import { ExternalLink, FolderOpen, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAppInfo, useCollectionSummary, useOpenDataDir } from "@/api/queries";
import { useUiState } from "@/components/layout/UiState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/misc";
import { openExternal } from "@/lib/external";

/** The sources whose data ygo downloads, and their terms. */
const SOURCES = [
  { key: "ygoprodeck", url: "https://ygoprodeck.com/" },
  {
    key: "yamlYugi",
    url: "https://github.com/DawnbrandBots/yaml-yugi",
    license: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  { key: "cardmarket", url: "https://www.cardmarket.com/fr/YuGiOh" },
] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-overline tracking-wider text-fg-secondary uppercase">{title}</h3>
      {children}
    </section>
  );
}

/**
 * « Aide » (sidebar): shortcuts, where the data lives, the welcome again, and the sources with
 * their attribution.
 */
export function HelpDialog() {
  const { t } = useTranslation();
  const { helpOpen, setHelpOpen, setWelcomeOpen } = useUiState();
  const info = useAppInfo().data;
  const summary = useCollectionSummary().data;
  const openDataDir = useOpenDataDir();
  const switchTo = (open: (value: boolean) => void) => {
    setHelpOpen(false);
    open(true);
  };
  const shortcuts: [ReactNode, string][] = [
    [
      <>
        <Kbd>Ctrl</Kbd>+<Kbd>K</Kbd>
      </>,
      t("help.keys.search"),
    ],
    [
      <>
        <Kbd>Ctrl</Kbd>+<Kbd>1</Kbd> · <Kbd>2</Kbd> · <Kbd>3</Kbd>
      </>,
      t("help.keys.spaces"),
    ],
    [
      <>
        <Kbd>Ctrl</Kbd>+<Kbd>Z</Kbd>
      </>,
      t("help.keys.undo"),
    ],
    [
      <>
        <Kbd>Ctrl</Kbd>+<Kbd>Y</Kbd> · <Kbd>Ctrl</Kbd>+<Kbd>Maj</Kbd>+<Kbd>Z</Kbd>
      </>,
      t("help.keys.redo"),
    ],
    [<Kbd key="enter">{t("form.keyEnter")}</Kbd>, t("help.keys.add")],
    [
      <>
        <Kbd>Ctrl</Kbd>+<Kbd>{t("form.keyEnter")}</Kbd>
      </>,
      t("help.keys.addContinue"),
    ],
    [<Kbd key="esc">{t("form.keyEsc")}</Kbd>, t("help.keys.close")],
  ];

  return (
    <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
      <DialogContent
        width="md"
        title={t("help.title")}
        description={t("help.version", { version: info?.version ?? "" })}
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap gap-2">
            <Button variant="outlined" onClick={() => switchTo(setWelcomeOpen)}>
              <Sparkles aria-hidden className="size-4" />
              {t("help.welcome")}
            </Button>
          </div>

          <Section title={t("help.shortcuts")}>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1.5 text-body">
              {shortcuts.map(([keys, what], index) => (
                <div key={index} className="contents">
                  <dt className="flex items-center gap-1 text-fg-secondary">{keys}</dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section title={t("help.data")}>
            <p className="text-body">
              {t("help.dataBody", { count: summary?.totalCards ?? 0 })}{" "}
              <span className="font-mono text-code">{info?.dataDir}</span>
            </p>
            <div>
              <Button variant="text" size="sm" onClick={() => openDataDir.mutate()}>
                <FolderOpen aria-hidden className="size-4" />
                {t("settings.openDataDir")}
              </Button>
            </div>
          </Section>

          <Section title={t("help.sources")}>
            <ul className="flex flex-col gap-1.5 text-body">
              {SOURCES.map((source) => (
                <li key={source.key}>
                  <button
                    type="button"
                    onClick={() => openExternal(source.url)}
                    className="inline-flex items-center gap-1 text-primary-text hover:underline"
                  >
                    {t(`help.source.${source.key}`)}
                    <ExternalLink aria-hidden className="size-3.5" />
                  </button>{" "}
                  <span className="text-fg-secondary">{t(`help.sourceUse.${source.key}`)}</span>
                  {"license" in source && (
                    <>
                      {" · "}
                      <button
                        type="button"
                        onClick={() => openExternal(source.license)}
                        className="text-primary-text hover:underline"
                      >
                        CC BY-SA 4.0
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <p className="text-caption text-fg-secondary">{t("help.konami")}</p>
          </Section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
