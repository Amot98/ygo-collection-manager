import {
  FileUp,
  Layers,
  Pencil,
  PencilLine,
  Plus,
  Trash,
  Trash2,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ChangeKind, Change_Serialize as Change } from "@/bindings";
import { notifySuccess } from "@/api/notify";
import { useHistory, useRevert, useRewind } from "@/api/queries";
import { useUiState } from "@/components/layout/UiState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Alert, Skeleton } from "@/components/ui/misc";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/cn";

/** Icon and colour of each change kind. */
const KINDS: Record<ChangeKind, { icon: LucideIcon; tone: string }> = {
  ADD: { icon: Plus, tone: "bg-success/15 text-success" },
  BULK_ADD: { icon: Layers, tone: "bg-success/15 text-success" },
  UPDATE: { icon: Pencil, tone: "bg-accent/15 text-accent-text" },
  BULK_UPDATE: { icon: PencilLine, tone: "bg-accent/15 text-accent-text" },
  DELETE: { icon: Trash, tone: "bg-error/15 text-error" },
  BULK_DELETE: { icon: Trash2, tone: "bg-error/15 text-error" },
  IMPORT: { icon: FileUp, tone: "bg-secondary/15 text-secondary-text" },
  REVERT: { icon: Undo2, tone: "bg-warning/15 text-warning" },
};

/** The undo journal, newest first, with « Annuler ce changement » and « Revenir ici ». */
export function HistoryDialog() {
  const { t } = useTranslation();
  const { historyOpen, setHistoryOpen } = useUiState();
  const history = useHistory();
  const revert = useRevert();
  const rewind = useRewind();
  const changes = history.data?.changes ?? [];
  const current = changes.find((c) => !c.undone)?.id;

  return (
    <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
      <DialogContent
        width="xl"
        title={t("history.title")}
        footer={<span className="mr-auto text-caption text-fg-secondary">{t("history.shortcuts")}</span>}
      >
        <div className="flex flex-col gap-3">
          <Alert tone="info">{t("history.explanation")}</Alert>
          {history.isPending && <Skeleton className="h-40" />}
          {history.data && changes.length === 0 && (
            <p className="py-8 text-center text-body text-fg-secondary">{t("history.empty")}</p>
          )}
          <ol className="flex flex-col">
            {changes.map((change) => (
              <Entry
                key={change.id}
                change={change}
                isCurrent={change.id === current}
                busy={revert.isPending || rewind.isPending}
                onRevert={() =>
                  revert.mutate(change.id, { onSuccess: () => notifySuccess(t("history.reverted")) })
                }
                onRewind={() =>
                  rewind.mutate(change.id, { onSuccess: () => notifySuccess(t("history.rewound")) })
                }
              />
            ))}
          </ol>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Entry({
  change,
  isCurrent,
  busy,
  onRevert,
  onRewind,
}: {
  change: Change;
  isCurrent: boolean;
  busy: boolean;
  onRevert: () => void;
  onRewind: () => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const { icon: Icon, tone } = KINDS[change.kind];
  const names =
    change.source == null && change.names.length
      ? change.nameCount > change.names.length
        ? t("history.moreNames", { list: change.names.join(", "), count: change.nameCount - change.names.length })
        : change.names.join(", ")
      : null;
  const detail =
    change.source != null
      ? t("history.source", { name: change.source })
      : change.fields.length
        ? t("history.fields", {
            list: change.fields.map((f) => t(`history.fieldNames.${f}`, { defaultValue: f })).join(", "),
          })
        : null;
  return (
    <li
      className={cn(
        "flex items-center gap-3 border-b border-border py-3 last:border-b-0",
        change.undone && "border-l-2 border-l-border-active pl-2",
      )}
    >
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", tone)}>
        <Icon aria-hidden className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-2">
          <span className={cn("text-body-strong", change.undone && "text-fg-secondary line-through")}>
            {t(`changeKinds.${change.kind}`)}
          </span>
          <span className="font-mono text-code text-fg-secondary">
            {t("history.cardCount", { count: change.cardCount })}
          </span>
          {isCurrent && (
            <span className="rounded-full bg-primary/15 px-2 text-overline text-primary-text uppercase">
              {t("history.current")}
            </span>
          )}
          {change.undone && <span className="text-caption text-fg-secondary">· {t("history.undone")}</span>}
        </span>
        {(names || detail) && (
          <span
            className="truncate text-caption text-fg-secondary"
            title={[names, detail].filter(Boolean).join(" · ")}
          >
            {names && <span className="text-fg">{names}</span>}
            {names && detail && " · "}
            {detail}
          </span>
        )}
      </div>
      <span className="shrink-0 text-caption text-fg-secondary" title={format.dateTime(change.createdAt)}>
        {format.relative(change.createdAt)}
      </span>
      {!change.undone && (
        <div className="flex shrink-0 gap-1">
          <Button variant="text" size="sm" disabled={busy} onClick={onRevert}>
            {t("history.revert")}
          </Button>
          {!isCurrent && (
            <Button variant="dangerText" size="sm" disabled={busy} onClick={onRewind}>
              {t("history.rewind")}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
