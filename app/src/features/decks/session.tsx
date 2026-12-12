import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { DeckLists } from "@/features/decks/rules";

/** What the shell needs from the deck being edited: the top bar's undo and redo act on it, the
 * sidebar marks it while it has unsaved changes, closing the window asks to save it. */
export type OpenDeck = {
  /** `null`: a new deck, not saved yet. */
  deckId: string | null;
  name: string;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  /** Saves the open deck; `false` when the save failed (the changes stay in the editor). */
  save: () => Promise<boolean>;
  /** Forgets the unsaved changes (the window is closing without them). */
  discard: () => void;
};

/** What « Exporter » exports: a saved deck, or the editor's working copy. */
export type ExportTarget = ({ id: string } | { name: string; lists: DeckLists }) & { format?: ExportFormat };
export type ExportFormat = "ydk" | "ydke" | "text" | "csv" | "sheet";

type Session = {
  openDeck: OpenDeck | null;
  setOpenDeck: (deck: OpenDeck | null) => void;
  importOpen: boolean;
  setImportOpen: (open: boolean) => void;
  exportTarget: ExportTarget | null;
  setExportTarget: (target: ExportTarget | null) => void;
};

const Context = createContext<Session | null>(null);

export function DeckSessionProvider({ children }: { children: ReactNode }) {
  const [openDeck, setOpenDeck] = useState<OpenDeck | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exportTarget, setExportTarget] = useState<ExportTarget | null>(null);
  const value = useMemo(
    () => ({ openDeck, setOpenDeck, importOpen, setImportOpen, exportTarget, setExportTarget }),
    [openDeck, importOpen, exportTarget],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- the hook belongs with its provider
export function useDeckSession(): Session {
  const value = useContext(Context);
  if (!value) throw new Error("useDeckSession() outside <DeckSessionProvider>");
  return value;
}
