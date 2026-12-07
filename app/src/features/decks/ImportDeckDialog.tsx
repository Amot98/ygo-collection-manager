import { Link, useNavigate } from "@tanstack/react-router";
import { FileUp, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toCoreError } from "@/api/core";
import { notifySuccess } from "@/api/notify";
import {
  useCreateDeck,
  useFetchDeckCards,
  useReadDeckFile,
  useResolveNames,
  useSettings,
} from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Alert, Spinner } from "@/components/ui/misc";
import { SegmentedGroup } from "@/components/ui/toggle-group";
import { parseTextList, parseYdk, parseYdke } from "@/features/decks/formats";
import { isPlayable, ZONE_MAX, ZONES, type DeckLists } from "@/features/decks/rules";
import { useDeckSession } from "@/features/decks/session";
import { NAME_MAX } from "@/features/decks/useDeckActions";
import { onFilesDropped, pickFileToOpen } from "@/lib/files";
import { cn } from "@/lib/cn";

type Source = "ydk" | "ydke" | "text";

/** What an import found: the deck as it will be created, what could not be found, what moved. */
/** `notPlayable`: Tokens and Skill cards found, left out (they never go in a deck). */
type Resolved = { lists: DeckLists; missing: string[]; moved: number; notPlayable: number };

const baseName = (path: string) =>
  (path.split(/[\\/]/).pop() ?? path)
    .replace(/\.(ydk|txt)$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();

/**
 * « Importer un deck »: a .ydk file, a ydke:// link or a text list. Cards are looked up in the
 * Database; those it lacks are listed (with a link to import one) and left out. Extra Deck
 * monsters found in the Main Deck move to the Extra. The import creates a new deck and opens it.
 */
export function ImportDeckDialog() {
  const { importOpen, setImportOpen } = useDeckSession();
  return (
    <Dialog open={importOpen} onOpenChange={setImportOpen}>
      {importOpen && <ImportDeckForm onDone={() => setImportOpen(false)} />}
    </Dialog>
  );
}

function ImportDeckForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const readFile = useReadDeckFile();
  const fetchCards = useFetchDeckCards();
  const resolveNames = useResolveNames();
  const create = useCreateDeck();
  const [source, setSource] = useState<Source>("ydk");
  const [file, setFile] = useState<{ path: string; text: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  // The lookup's answer and the input it answers: anything else is still being looked up.
  const [answer, setAnswer] = useState<{ key: string; resolved: Resolved | null } | null>(null);
  const [over, setOver] = useState(false);

  const load = (path: string) => {
    setFileError(null);
    readFile.mutate(path, {
      onSuccess: (content) => {
        setFile({ path, text: content });
        if (!nameTouched) setName(baseName(path).slice(0, NAME_MAX));
      },
      onError: (error) => {
        setFile(null);
        setFileError(
          toCoreError(error).code === "FILE_IO"
            ? t("decks.importDialog.fileError")
            : t(`errors.${toCoreError(error).code}`),
        );
      },
    });
  };

  // Files dropped on the window while the .ydk source is chosen.
  useEffect(() => {
    if (source !== "ydk") return;
    return onFilesDropped({ over: setOver, drop: (paths) => paths[0] && load(paths[0]) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  let invalidLink = false;
  let parsed: DeckLists | null = null;
  if (source === "ydk" && file) parsed = parseYdk(file.text);
  if (source === "ydke" && link.trim()) {
    try {
      parsed = parseYdke(link);
    } catch {
      invalidLink = true;
    }
  }
  const key = `${source}:${lang}:${source === "text" ? text : JSON.stringify(parsed)}`;
  const resolving = answer?.key !== key;
  const resolved = resolving ? null : (answer?.resolved ?? null);

  // Look the cards up (after a pause while typing a list).
  useEffect(() => {
    let cancelled = false;
    const run = async (): Promise<Resolved | null> => {
      if (source === "text") {
        const lines = parseTextList(text);
        if (lines.length === 0) return null;
        const found = await resolveNames(
          lines.map((l) => l.name),
          lang,
        );
        const lists: DeckLists = { main: [], extra: [], side: [] };
        const missing: string[] = [];
        let moved = 0;
        let notPlayable = 0;
        for (const line of lines) {
          const info = found.get(line.name);
          if (!info) {
            missing.push(line.name);
            continue;
          }
          if (!isPlayable(info.card)) {
            notPlayable += line.qty;
            continue;
          }
          const zone = line.zone === "main" && info.card.extra ? "extra" : line.zone;
          if (zone !== line.zone) moved += line.qty;
          for (let i = 0; i < Math.min(line.qty, 60); i++) lists[zone].push(info.card.passcode);
        }
        return { lists, missing, moved, notPlayable };
      }
      if (!parsed) return null;
      const all = [...new Set([...parsed.main, ...parsed.extra, ...parsed.side])];
      const known = new Map((await fetchCards(all.slice(0, 500), lang)).map((c) => [c.card.passcode, c]));
      const lists: DeckLists = { main: [], extra: [], side: [] };
      const missing = new Set<string>();
      let moved = 0;
      let notPlayable = 0;
      for (const zone of ZONES)
        for (const passcode of parsed[zone]) {
          const info = known.get(passcode);
          if (!info) {
            missing.add(String(passcode));
            continue;
          }
          if (!isPlayable(info.card)) {
            notPlayable += 1;
            continue;
          }
          const target = zone === "main" && info.card.extra ? "extra" : zone;
          if (target !== zone) moved += 1;
          lists[target].push(passcode);
        }
      return { lists, missing: [...missing], moved, notPlayable };
    };
    const timer = setTimeout(
      () =>
        void run()
          .catch(() => null)
          .then((result) => {
            if (!cancelled) setAnswer({ key, resolved: result });
          }),
      source === "text" ? 500 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const lists = resolved?.lists;
  const tooLarge = lists ? ZONES.some((zone) => lists[zone].length > ZONE_MAX[zone]) : false;
  const total = lists ? lists.main.length + lists.extra.length + lists.side.length : 0;
  const finalName = (name.trim() || t("decks.defaultName")).slice(0, NAME_MAX);

  const submit = () => {
    if (!resolved || !lists) return;
    const trimmed: DeckLists = {
      main: lists.main.slice(0, ZONE_MAX.main),
      extra: lists.extra.slice(0, ZONE_MAX.extra),
      side: lists.side.slice(0, ZONE_MAX.side),
    };
    create.mutate(
      { name: finalName, ...trimmed },
      {
        onSuccess: (deck) => {
          onDone();
          notifySuccess(t("decks.toast.imported"), {
            description: [
              deck.name,
              resolved.moved > 0 && t("decks.toast.importedMoved", { count: resolved.moved }),
              resolved.missing.length > 0 &&
                t("decks.toast.importedSkipped", { count: resolved.missing.length }),
            ]
              .filter(Boolean)
              .join(" · "),
          });
          void navigate({ to: "/decks/$deckId", params: { deckId: deck.id } });
        },
      },
    );
  };

  return (
    <DialogContent
      title={t("decks.importDialog.title")}
      className="max-w-dialog-deck-import"
      footer={
        <>
          <Button variant="text" onClick={onDone}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={submit}
            loading={create.isPending}
            disabled={!resolved || total === 0 || resolving}
          >
            {resolved && resolved.missing.length > 0
              ? t("decks.importDialog.submitWithout", { count: resolved.missing.length })
              : t("decks.importDialog.submit")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-1">
        <div className="flex flex-col gap-1.5">
          <span id="deck-import-source" className="text-body-strong">
            {t("decks.importDialog.source")}
          </span>
          <SegmentedGroup
            label={t("decks.importDialog.source")}
            value={source}
            onValueChange={setSource}
            options={(["ydk", "ydke", "text"] as const).map((value) => ({
              value,
              label: t(`decks.importDialog.sources.${value}`),
            }))}
          />
        </div>

        {source === "ydk" && (
          <div
            className={cn(
              "flex flex-col items-center gap-2 rounded-md border-2 border-dashed p-6 text-center",
              over ? "border-border-active bg-primary/8" : "border-border",
            )}
          >
            <FileUp aria-hidden className="size-6 text-fg-secondary" />
            <p className="text-body">{t("decks.importDialog.drop")}</p>
            <span className="text-caption text-fg-secondary">{t("decks.importDialog.or")}</span>
            <Button
              variant="outlined"
              loading={readFile.isPending}
              onClick={() =>
                void pickFileToOpen([{ name: "YDK", extensions: ["ydk"] }], "deck.ydk").then(
                  (path) => path && load(path),
                )
              }
            >
              {t("decks.importDialog.choose")}
            </Button>
            {file && (
              <span className="font-mono text-caption text-fg-secondary">
                {t("decks.importDialog.chosen", { name: file.path.split(/[\\/]/).pop() })}
              </span>
            )}
            {fileError && (
              <span role="alert" className="text-caption text-error">
                {fileError}
              </span>
            )}
          </div>
        )}

        {source === "ydke" && (
          <Field
            label={t("decks.importDialog.ydkeLabel")}
            error={invalidLink ? t("decks.importDialog.invalidYdke") : null}
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={link}
                placeholder="ydke://…"
                className="font-mono"
                onChange={(e) => setLink(e.target.value)}
              />
            )}
          </Field>
        )}

        {source === "text" && (
          <Field label={t("decks.importDialog.textLabel")} hint={t("decks.importDialog.textHint")}>
            {({ id, describedBy }) => (
              <Textarea
                id={id}
                aria-describedby={describedBy}
                value={text}
                rows={8}
                className="font-mono"
                onChange={(e) => setText(e.target.value)}
              />
            )}
          </Field>
        )}

        <div role="status" className="flex min-h-6 items-center gap-2 text-body">
          {resolving ? (
            <>
              <Spinner />
              <span className="text-fg-secondary">{t("decks.importDialog.resolving")}</span>
            </>
          ) : lists ? (
            <span className={cn("font-mono tabular-nums", tooLarge && "text-warning")}>
              {t("decks.importDialog.preview", {
                main: lists.main.length,
                extra: lists.extra.length,
                side: lists.side.length,
              })}
            </span>
          ) : (
            <span className="text-fg-secondary">{t("decks.importDialog.nothing")}</span>
          )}
        </div>

        {resolved && resolved.notPlayable > 0 && (
          <Alert tone="warning" icon={<TriangleAlert aria-hidden className="size-4 text-warning" />}>
            {t("decks.importDialog.notPlayable", { count: resolved.notPlayable })}
          </Alert>
        )}
        {resolved && resolved.missing.length > 0 && (
          <Alert
            tone="warning"
            icon={<TriangleAlert aria-hidden className="size-4 text-warning" />}
            title={t("decks.importDialog.notFound", { count: resolved.missing.length })}
          >
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {resolved.missing.slice(0, 12).map((missing) =>
                /^\d+$/.test(missing) ? (
                  <li key={missing}>
                    <Link
                      to="/settings/$tab"
                      params={{ tab: "data" }}
                      search={{ scope: "CARD", passcode: missing }}
                      onClick={onDone}
                      className="font-mono text-primary-text underline underline-offset-2"
                      title={t("decks.importDialog.importCard", { passcode: missing })}
                    >
                      {missing}
                    </Link>
                  </li>
                ) : (
                  <li key={missing} className="font-mono">
                    {missing}
                  </li>
                ),
              )}
              {resolved.missing.length > 12 && <li>…</li>}
            </ul>
          </Alert>
        )}

        <Field label={t("decks.importDialog.nameLabel")}>
          {({ id }) => (
            <Input
              id={id}
              value={name}
              maxLength={NAME_MAX}
              placeholder={t("decks.defaultName")}
              onChange={(e) => {
                setName(e.target.value);
                setNameTouched(true);
              }}
            />
          )}
        </Field>
      </div>
    </DialogContent>
  );
}
