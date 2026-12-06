import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { CollectionCard_Serialize as CollectionCard } from "@/bindings";

/** What opens the card form: nothing (blank), a catalogue card to pre-fill, or a row to edit. */
export type CardFormTarget =
  | { mode: "add"; passcode?: number; name?: string; set?: string; archetype?: string | null }
  | { mode: "edit"; card: CollectionCard };

type UiState = {
  cardForm: CardFormTarget | null;
  openCardForm: (target?: CardFormTarget) => void;
  closeCardForm: () => void;
  historyOpen: boolean;
  setHistoryOpen: (open: boolean) => void;
  welcomeOpen: boolean;
  setWelcomeOpen: (open: boolean) => void;
  helpOpen: boolean;
  setHelpOpen: (open: boolean) => void;
};

const Context = createContext<UiState | null>(null);

/** The overlays any screen can open: card form, history, welcome, help. */
export function UiStateProvider({ children }: { children: ReactNode }) {
  const [cardForm, setCardForm] = useState<CardFormTarget | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const openCardForm = useCallback((target?: CardFormTarget) => setCardForm(target ?? { mode: "add" }), []);
  const closeCardForm = useCallback(() => setCardForm(null), []);
  const value = useMemo(
    () => ({
      cardForm,
      openCardForm,
      closeCardForm,
      historyOpen,
      setHistoryOpen,
      welcomeOpen,
      setWelcomeOpen,
      helpOpen,
      setHelpOpen,
    }),
    [cardForm, openCardForm, closeCardForm, historyOpen, welcomeOpen, helpOpen],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- the hook belongs with its provider
export function useUiState(): UiState {
  const value = useContext(Context);
  if (!value) throw new Error("useUiState() outside <UiStateProvider>");
  return value;
}
