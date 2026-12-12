import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Link, useBlocker, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { ArrowLeft, FileQuestion, ServerCrash } from "lucide-react";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Deck_Serialize as Deck, DeckInput_Deserialize as DeckInput } from "@/bindings";
import { toCoreError } from "@/api/core";
import { notifyFailure, notifyInfo, notifySuccess } from "@/api/notify";
import {
  useCreateDeck,
  useDatabaseStatus,
  useDeck,
  useDeckCards,
  useSaveDeck,
  useSettings,
  useUpdateSettings,
} from "@/api/queries";
import { CardThumb } from "@/components/domain/CardThumb";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { DeckChecksBands } from "@/features/decks/DeckChecks";
import { DeleteDeckDialog, LeaveDeckDialog } from "@/features/decks/DeckDialogs";
import { DeckHeader } from "@/features/decks/DeckHeader";
import { DeckPanel } from "@/features/decks/DeckPanel";
import { DeckStats } from "@/features/decks/DeckStats";
import { OpeningHand } from "@/features/decks/OpeningHand";
import { ZoneSection, type ZoneActions } from "@/features/decks/DeckZones";
import { previewDrop, type DragSource, type DropPreview, type DropTarget } from "@/features/decks/dnd";
import { clearDraft, readDraft, writeDraft } from "@/features/decks/drafts";
import {
  addCopy,
  editorReducer,
  initialEditor,
  moveCopy,
  removeAll,
  removeAt,
  rename,
  replaceZone,
  sameSnapshot,
  setCover,
  setHandGroups,
  type Snapshot,
} from "@/features/decks/editor";
import { refusalText } from "@/features/decks/messages";
import {
  allCopies,
  allocateOwnership,
  canAdd,
  emptyLists,
  genesysReport,
  moveGroup,
  sortZone,
  validateDeck,
  valueCents,
  ZONES,
  type CardMap,
  type DeckCardInfo,
  type Zone,
} from "@/features/decks/rules";
import type { DeckCheck, DeckSearch, QuickFilter } from "@/features/decks/search";
import { useDeckSession } from "@/features/decks/session";
import { useUiState } from "@/components/layout/UiState";
import { exactNameQuery } from "@/lib/exactName";
import { useDeckActions } from "@/features/decks/useDeckActions";

/** `/decks/:id` and `/decks/nouveau`: the deck, the checks, and the Database beside it. */
export function DeckBuilderPage() {
  const { t } = useTranslation();
  const params = useParams({ strict: false }) as { deckId?: string };
  const id = params.deckId ?? null;
  const saved = useDeck(id);

  if (id && saved.isPending) return <BuilderSkeleton />;
  if (id && saved.isError) {
    const notFound = toCoreError(saved.error).code === "NOT_FOUND";
    return (
      <div className="relative overflow-y-auto px-8 py-6">
        <EmptyState
          role={notFound ? "status" : "alert"}
          tone={notFound ? "primary" : "error"}
          icon={notFound ? FileQuestion : ServerCrash}
          title={notFound ? t("decks.notFound.title") : t("states.coreUnavailable")}
          actions={
            notFound ? (
              <Link
                to="/decks"
                className="inline-flex h-control-md items-center rounded-md bg-primary px-4 text-body-strong text-primary-fg"
              >
                {t("decks.notFound.back")}
              </Link>
            ) : (
              <Button onClick={() => void saved.refetch()} loading={saved.isFetching}>
                {t("states.retry")}
              </Button>
            )
          }
        >
          <p>{notFound ? t("decks.notFound.body") : t("states.coreUnavailableBody")}</p>
        </EmptyState>
      </div>
    );
  }
  return <Builder key={id ?? "new"} id={id} saved={saved.data ?? null} />;
}

function BuilderSkeleton() {
  const { t } = useTranslation();
  return (
    <div role="status" aria-label={t("decks.builder.loading")} className="flex min-h-0 flex-1">
      <div className="flex flex-1 flex-col gap-4 px-7 py-6">
        <Skeleton className="h-10 w-96" />
        <Skeleton className="h-24" />
        {ZONES.map((zone) => (
          <div key={zone} className="flex flex-wrap gap-1.5 rounded-lg border border-border p-4">
            {Array.from({ length: zone === "main" ? 12 : 5 }, (_, i) => (
              <Skeleton key={i} className="h-deck-tile-h w-deck-tile-w" />
            ))}
          </div>
        ))}
      </div>
      <div className="w-deck-panel border-l border-border bg-paper" />
    </div>
  );
}

/** Only real zones and slots count: the panel the card came from is not a target. */
const collisions: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const found = hits.length > 0 ? hits : rectIntersection(args);
  const slot = found.find((c) => String(c.id).startsWith("slot:"));
  return slot ? [slot] : found.filter((c) => String(c.id).startsWith("zone:"));
};

function Builder({ id, saved }: { id: string | null; saved: Deck | null }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as DeckSearch;
  const settings = useSettings().data;
  const updateSettings = useUpdateSettings();
  const lang = settings?.cardLanguage ?? "fr";
  const status = useDatabaseStatus().data;
  const session = useDeckSession();
  const { openCardForm } = useUiState();
  const actions = useDeckActions();
  const create = useCreateDeck({ silent: true });
  const saveDeck = useSaveDeck({ silent: true });

  const initial = useMemo<Snapshot>(
    () =>
      saved
        ? {
            name: saved.name,
            cover: saved.cover ?? null,
            lists: { main: saved.main, extra: saved.extra, side: saved.side },
            handGroups: saved.handGroups,
          }
        : { name: t("decks.defaultName"), cover: null, lists: emptyLists(), handGroups: [] },
    // Only at opening: the editor owns the working copy from then on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [editor, dispatch] = useReducer(editorReducer, initial, initialEditor);
  const { present } = editor;
  const lists = present.lists;
  const dirty = !sameSnapshot(present, editor.base);
  const [renaming, setRenaming] = useState(id === null);
  const [deleting, setDeleting] = useState(false);
  // « Dupliquer » with unsaved changes asks first whether to save them.
  const [duplicating, setDuplicating] = useState(false);
  const [draft, setDraft] = useState<Snapshot | null>(() => {
    const stored = readDraft(id);
    return stored && !sameSnapshot(stored, initial) ? stored : null;
  });

  // ── what the cards are ────────────────────────────────────────────────────────────────────
  const deckCards = useDeckCards(allCopies(lists), lang);
  const [added, setAdded] = useState<Map<number, DeckCardInfo>>(() => new Map());
  const cards: CardMap = useMemo(() => {
    const map = new Map(added);
    for (const info of deckCards.data ?? []) map.set(info.card.passcode, info);
    return map;
  }, [added, deckCards.data]);
  const nameOf = useCallback(
    (passcode: number) => cards.get(passcode)?.card.name ?? String(passcode),
    [cards],
  );
  const frameOf = useCallback((passcode: number) => cards.get(passcode)?.card.frame ?? null, [cards]);
  const remember = useCallback((info: DeckCardInfo) => {
    setAdded((map) =>
      map.get(info.card.passcode) === info ? map : new Map(map).set(info.card.passcode, info),
    );
  }, []);

  // ── checks ────────────────────────────────────────────────────────────────────────────────
  const check: DeckCheck = search.check ?? "normal";
  const kind: QuickFilter = search.kind ?? "all";
  const ownedOnly = search.owned ?? check === "ownership";
  const issues = useMemo(
    () => (deckCards.isPending ? [] : validateDeck(lists, cards)),
    [lists, cards, deckCards.isPending],
  );
  const ownership = useMemo(() => allocateOwnership(lists, cards), [lists, cards]);
  const cap = settings?.genesysCap ?? 100;
  const genesys = useMemo(() => genesysReport(lists, cards, cap), [lists, cards, cap]);
  const value = useMemo(() => valueCents(lists, cards), [lists, cards]);
  const setSearch = useCallback(
    (patch: Partial<DeckSearch>) =>
      void navigate({ to: ".", search: (s: Record<string, unknown>) => ({ ...s, ...patch }), replace: true }),
    [navigate],
  );

  // ── changes ───────────────────────────────────────────────────────────────────────────────
  const apply = useCallback((change: (s: Snapshot) => Snapshot) => dispatch({ type: "apply", change }), []);

  const refuse = useCallback(
    (message: string, putInSide?: () => void) =>
      notifyFailure(
        message,
        putInSide ? { action: { label: t("decks.refusal.putInSide"), onClick: putInSide } } : {},
      ),
    [t],
  );

  // « Mettre dans le Side » after a full zone: the Side, as the deck is when it is clicked.
  const toSide = useRef<(info: DeckCardInfo) => void>(() => undefined);
  const add = useCallback(
    (info: DeckCardInfo, requested: Zone, index?: number) => {
      remember(info);
      const { zone, refusal } = canAdd(lists, info.card, requested);
      if (refusal) {
        const side =
          refusal.reason === "zoneFull" && zone !== "side" ? () => toSide.current(info) : undefined;
        return refuse(refusalText(t, refusal, info.card.name), side);
      }
      apply(addCopy(info.card.passcode, zone, zone === requested ? index : undefined));
    },
    [lists, apply, refuse, remember, t],
  );
  useEffect(() => {
    toSide.current = (info) => add(info, "side");
  }, [add]);

  const zoneActions: ZoneActions = useMemo(
    () => ({
      addOne: (info, zone) => add(info, zone),
      removeAt: (zone, index) => apply(removeAt(zone, index)),
      removeAll: (passcode) => apply(removeAll(passcode)),
      removeFromZone: (zone, passcode) =>
        apply(
          replaceZone(
            zone,
            lists[zone].filter((p) => p !== passcode),
          ),
        ),
      moveGroup: (zone, passcode, by) => apply(replaceZone(zone, moveGroup(lists[zone], passcode, by))),
      moveTo: (zone, index, to) => {
        const passcode = lists[zone][index];
        const info = passcode === undefined ? undefined : cards.get(passcode);
        if (!info) return;
        const { zone: target, refusal } = canAdd(lists, info.card, to, { moving: true });
        if (refusal) return refuse(refusalText(t, refusal, info.card.name));
        apply(moveCopy(zone, index, target));
      },
      sort: (zone) => apply(replaceZone(zone, sortZone(lists[zone], cards))),
      showInDatabase: (name) => setSearch({ q: exactNameQuery(name), kind: "all", owned: false }),
      addToCollection: ({ card }) =>
        openCardForm({ mode: "add", passcode: card.passcode, name: card.name, archetype: card.archetype }),
      setCover: (passcode) => apply(setCover(passcode)),
    }),
    [apply, add, lists, cards, refuse, t, setSearch, openCardForm],
  );

  // ── saving ────────────────────────────────────────────────────────────────────────────────
  const leaving = useRef(false);
  const saving = create.isPending || saveDeck.isPending;
  const retry = useRef<() => void>(() => undefined);
  const save = useCallback(async (): Promise<boolean> => {
    const input: DeckInput = {
      name: present.name.trim() || t("decks.defaultName"),
      cover: present.cover,
      ...present.lists,
      handGroups: present.handGroups,
    };
    try {
      if (id) {
        const deck = await saveDeck.mutateAsync({ id, deck: input });
        dispatch({
          type: "saved",
          snapshot: {
            name: deck.name,
            cover: deck.cover ?? null,
            lists: { main: deck.main, extra: deck.extra, side: deck.side },
            handGroups: deck.handGroups,
          },
        });
        clearDraft(id);
      } else {
        const deck = await create.mutateAsync(input);
        clearDraft(null);
        leaving.current = true;
        void navigate({
          to: "/decks/$deckId",
          params: { deckId: deck.id },
          search: (s: Record<string, unknown>) => s,
          replace: true,
        });
      }
      notifySuccess(t("decks.toast.saved"));
      return true;
    } catch {
      notifyFailure(t("decks.toast.saveFailed"), {
        description: t("decks.toast.saveFailedBody"),
        action: { label: t("decks.toast.retry"), onClick: () => retry.current() },
      });
      return false;
    }
  }, [present, id, saveDeck, create, navigate, t]);
  // Stable entry points for the shell and the retry toast: `save` changes with every edit.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
    retry.current = () => void save();
  }, [save]);

  // The safety net: unsaved changes survive a reload.
  useEffect(() => {
    if (draft) return;
    if (dirty) writeDraft(id, present);
    else clearDraft(id);
  }, [dirty, present, id, draft]);

  // Ctrl+S saves, wherever the focus is.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (dirty && !saving) void save();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dirty, saving, save]);

  // The shell's undo, redo, sidebar dot and close guard see this deck.
  const { setOpenDeck } = session;
  const canUndo = editor.past.length > 0;
  const canRedo = editor.future.length > 0;
  useEffect(() => {
    setOpenDeck({
      deckId: id,
      name: present.name,
      dirty,
      canUndo,
      canRedo,
      undo: () => dispatch({ type: "undo" }),
      redo: () => dispatch({ type: "redo" }),
      save: () => saveRef.current(),
      discard: () => clearDraft(id),
    });
  }, [setOpenDeck, id, present.name, dirty, canUndo, canRedo]);
  useEffect(() => () => setOpenDeck(null), [setOpenDeck]);

  // Leaving the deck with changes asks first (search params changing is not leaving).
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => dirty && !leaving.current && current.pathname !== next.pathname,
    enableBeforeUnload: false,
    withResolver: true,
  });

  // ── dragging ──────────────────────────────────────────────────────────────────────────────
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );
  const [dragged, setDragged] = useState<DragSource | null>(null);
  const [preview, setPreview] = useState<DropPreview | null>(null);
  const onDragStart = (event: DragStartEvent) => {
    const source = event.active.data.current as DragSource | undefined;
    if (source) remember(source.info);
    setDragged(source ?? null);
    setPreview(null);
  };
  const onDragMove = (event: DragMoveEvent) => {
    const next = previewDrop(event, lists);
    setPreview((current) =>
      current?.zone === next?.zone &&
      current?.index === next?.index &&
      current?.refusal?.reason === next?.refusal?.reason
        ? current
        : next,
    );
  };
  const onDragEnd = (event: DragEndEvent) => {
    const source = event.active.data.current as DragSource | undefined;
    const target = event.over?.data.current as DropTarget | undefined;
    const drop = previewDrop(event, lists);
    setDragged(null);
    setPreview(null);
    if (!source || !target || !drop || drop.same) return;
    if (drop.refusal) {
      const side =
        drop.refusal.reason === "zoneFull" && drop.zone !== "side" && source.kind === "panel"
          ? () => add(source.info, "side")
          : undefined;
      return refuse(refusalText(t, drop.refusal, source.info.card.name), side);
    }
    if (source.kind === "panel") apply(addCopy(source.info.card.passcode, drop.zone, drop.index));
    else apply(moveCopy(source.zone, source.index, drop.zone, drop.index));
  };
  const zoneName = (id: string | number | undefined) => {
    const zone = String(id ?? "").split(":")[1] as Zone | undefined;
    return zone && ZONES.includes(zone) ? t(`decks.zones.${zone}`) : "";
  };
  const nameIn = (data: unknown) => (data as DragSource | undefined)?.info.card.name ?? "";
  const announcements: Announcements = {
    onDragStart: ({ active }) => t("decks.dnd.pickUp", { name: nameIn(active.data.current) }),
    onDragOver: ({ active, over }) =>
      over
        ? t("decks.dnd.over", { name: nameIn(active.data.current), zone: zoneName(over.id) })
        : t("decks.dnd.overNothing", { name: nameIn(active.data.current) }),
    onDragEnd: ({ active, over }) =>
      over
        ? t("decks.dnd.drop", { name: nameIn(active.data.current), zone: zoneName(over.id) })
        : t("decks.dnd.cancel", { name: nameIn(active.data.current) }),
    onDragCancel: ({ active }) => t("decks.dnd.cancel", { name: nameIn(active.data.current) }),
  };

  // ── rendering ─────────────────────────────────────────────────────────────────────────────
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisions}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setDragged(null);
        setPreview(null);
      }}
      accessibility={{ announcements, screenReaderInstructions: { draggable: t("decks.dnd.instructions") } }}
    >
      <div className="flex min-h-0 flex-1">
        <div className="@container relative flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-7 py-6">
          <Link
            to="/decks"
            className="inline-flex items-center gap-2 self-start text-body-strong text-primary-text"
          >
            <ArrowLeft aria-hidden className="size-4" />
            {t("decks.backToDecks")}
          </Link>
          <DeckHeader
            name={present.name}
            onRename={(name) => apply(rename(name))}
            renaming={renaming}
            setRenaming={setRenaming}
            issues={issues}
            nameOf={nameOf}
            dirty={dirty}
            saving={saving}
            onSave={() => void save()}
            savedAt={saved?.updatedAt ?? null}
            banlistDate={status?.lastFullImportAt ?? null}
            isNew={id === null}
            onImport={() => session.setImportOpen(true)}
            onExport={() => session.setExportTarget({ name: present.name, lists })}
            onDuplicate={() => {
              if (!id) return;
              if (dirty) setDuplicating(true);
              else void actions.duplicate(id, present.name).catch(() => undefined);
            }}
            onDelete={() => setDeleting(true)}
            check={check}
            onCheck={(next) => setSearch({ check: next === "normal" ? undefined : next, owned: undefined })}
            view={search.view ?? "tiles"}
            onView={(next) => setSearch({ view: next === "tiles" ? undefined : next })}
          />
          <DeckStats
            lists={lists}
            owned={ownership.ownedCount}
            missingCount={ownership.missingCount}
            missingValueCents={ownership.missingValueCents}
            valueCents={value}
            priced={deckCards.data?.some((c) => c.priceCents != null) ?? false}
            genesys={status?.genesysImportedAt ? genesys : null}
            showGenesys={check === "genesys"}
          />
          <DeckChecksBands
            check={check}
            lists={lists}
            cards={cards}
            ownership={ownership}
            genesys={genesys}
            genesysDate={status?.genesysImportedAt ?? null}
            cap={cap}
            onCap={(next) => updateSettings.mutate({ genesysCap: next })}
            nameOf={nameOf}
            onCsv={() => session.setExportTarget({ name: present.name, lists, format: "csv" })}
          />
          {ZONES.map((zone) => (
            <ZoneSection
              key={zone}
              zone={zone}
              lists={lists}
              cards={cards}
              check={check}
              owned={ownership.owned[zone]}
              preview={preview}
              cover={present.cover}
              view={search.view ?? "tiles"}
              dragging={dragged !== null}
              actions={zoneActions}
            />
          ))}
          <OpeningHand
            groups={present.handGroups}
            onChange={(groups) => apply(setHandGroups(groups))}
            main={lists.main}
            nameOf={nameOf}
            frameOf={frameOf}
          />
        </div>
        <DeckPanel
          q={search.q ?? ""}
          kind={kind}
          ownedOnly={ownedOnly}
          onKind={(next) => setSearch({ kind: next === "all" ? undefined : next })}
          onOwnedOnly={(on) => setSearch({ owned: on })}
          lang={lang}
          lists={lists}
          check={check}
          onAdd={(info, zone) => add(info, zone)}
        />
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged && (
          <span className="block w-fit rotate-drag rounded-sm shadow-e3 ring-2 ring-primary">
            <CardThumb
              passcode={dragged.info.card.passcode}
              name={dragged.info.card.name}
              frame={dragged.info.card.frame}
              size="tile"
            />
          </span>
        )}
      </DragOverlay>
      {preview?.refusal && dragged && (
        <p role="alert" className="sr-only">
          {t("decks.dnd.refused", { reason: refusalText(t, preview.refusal, dragged.info.card.name) })}
        </p>
      )}

      <ConfirmDialog
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open) {
            clearDraft(id);
            setDraft(null);
          }
        }}
        title={t("decks.draft.title")}
        confirmLabel={t("decks.draft.restore")}
        cancelLabel={t("decks.draft.discard")}
        tone="primary"
        onConfirm={() => {
          if (draft) {
            dispatch({ type: "restore", snapshot: draft });
            notifyInfo(t("decks.draft.restore"));
          }
          setDraft(null);
        }}
      >
        <p>{t("decks.draft.body", { name: draft?.name ?? present.name })}</p>
      </ConfirmDialog>
      <LeaveDeckDialog
        name={present.name}
        open={blocker.status === "blocked"}
        saving={saving}
        onCancel={() => blocker.reset?.()}
        onDiscard={() => {
          clearDraft(id);
          leaving.current = true;
          blocker.proceed?.();
        }}
        onSave={() =>
          void save().then((ok) => {
            if (ok) {
              leaving.current = true;
              blocker.proceed?.();
            } else blocker.reset?.();
          })
        }
      />
      <LeaveDeckDialog
        name={present.name}
        open={duplicating}
        saving={saving}
        onCancel={() => setDuplicating(false)}
        onDiscard={() => {
          setDuplicating(false);
          if (id) void actions.duplicate(id, saved?.name ?? present.name).catch(() => undefined);
        }}
        onSave={() =>
          void save().then((ok) => {
            setDuplicating(false);
            if (ok && id)
              void actions
                .duplicate(id, present.name.trim() || t("decks.defaultName"))
                .catch(() => undefined);
          })
        }
      />
      {id && (
        <DeleteDeckDialog
          name={present.name}
          open={deleting}
          onOpenChange={setDeleting}
          pending={actions.pending}
          onConfirm={() =>
            void actions
              .remove(id)
              .then(() => {
                setDeleting(false);
                leaving.current = true;
                void navigate({ to: "/decks" });
              })
              .catch(() => undefined)
          }
        />
      )}
    </DndContext>
  );
}
