import { useTranslation } from "react-i18next";
import { useAppInfo } from "@/api/queries";
import { releaseNotes, type Block, type Inline } from "@/features/settings/notes";

/** Paramètres › Nouveautés: what changed in the installed version and the ones before it. */
export function ReleaseNotes() {
  const { t, i18n } = useTranslation();
  const installed = useAppInfo().data?.version;
  if (!installed) return null;
  const notes = releaseNotes(installed, i18n.language);

  if (!notes.length) return <p className="text-body text-fg-secondary">{t("releaseNotes.empty")}</p>;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-caption text-fg-secondary">{t("releaseNotes.hint")}</p>
      {notes.map((note) => (
        <article
          key={note.version}
          aria-labelledby={`release-${note.version}`}
          className="flex flex-col gap-3 rounded-md border border-border bg-paper p-4"
        >
          <header className="flex items-center gap-3">
            <h2 id={`release-${note.version}`} className="font-display text-h3">
              {t("releaseNotes.version", { version: note.version })}
            </h2>
            {note.version === installed && (
              <span className="rounded-full border border-primary/45 bg-primary/15 px-2 text-caption text-primary-text">
                {t("releaseNotes.installed")}
              </span>
            )}
          </header>
          <NoteBlocks blocks={note.blocks} />
        </article>
      ))}
    </div>
  );
}

/** A note's headings, paragraphs and lists, as in Nouveautés and the update banner. */
export function NoteBlocks({ blocks }: { blocks: Block[] }) {
  return blocks.map((block, i) => <NoteBlock key={i} block={block} />);
}

function NoteBlock({ block }: { block: Block }) {
  switch (block.kind) {
    case "heading":
      return (
        <h3 className="text-body-strong">
          <Text parts={block.text} />
        </h3>
      );
    case "paragraph":
      return (
        <p className="text-body">
          <Text parts={block.text} />
        </p>
      );
    case "list":
      return (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-body">
          {block.items.map((item, i) => (
            <li key={i}>
              <Text parts={item} />
            </li>
          ))}
        </ul>
      );
  }
}

function Text({ parts }: { parts: Inline[] }) {
  return parts.map((part, i) =>
    part.kind === "strong" ? (
      <strong key={i} className="text-body-strong">
        {part.text}
      </strong>
    ) : part.kind === "code" ? (
      <code key={i} className="rounded-sm bg-surface-hover px-1 font-mono">
        {part.text}
      </code>
    ) : (
      part.text
    ),
  );
}
