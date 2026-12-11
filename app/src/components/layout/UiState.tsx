import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type {
  CollectionCard_Serialize as CollectionCard,
  CollectionRarity,
  PhotoRecognition_Serialize as PhotoRecognition,
  Want_Serialize as Want,
} from "@/bindings";

/** A photo of « Photos à valider », by its file name, and what it shows. */
export type ScanPhotoTarget = { name: string; recognition: PhotoRecognition };

/**
 * What opens the card form: nothing (blank), a Database card to pre-fill, a photo of the scan
 * folder, or a row to edit.
 */
export type CardFormTarget =
  | {
      mode: "add";
      passcode?: number;
      name?: string;
      set?: string;
      archetype?: string | null;
      /** A photo of « Photos à valider »: the form starts from its first card, and adding settles it. */
      photo?: ScanPhotoTarget;
    }
  | { mode: "edit"; card: CollectionCard };

/** What opens the wishlist form: a blank want, one for a given card, or a want to change. */
export type WantFormTarget =
  | { mode: "add"; passcode?: number; name?: string; setCode?: string; rarity?: CollectionRarity }
  | { mode: "edit"; want: Want };

type UiState = {
  wantForm: WantFormTarget | null;
  openWantForm: (target?: WantFormTarget) => void;
  closeWantForm: () => void;
  cardForm: CardFormTarget | null;
  openCardForm: (target?: CardFormTarget) => void;
  closeCardForm: () => void;
  historyOpen: boolean;
  setHistoryOpen: (open: boolean) => void;
  welcomeOpen: boolean;
  setWelcomeOpen: (open: boolean) => void;
  helpOpen: boolean;
  setHelpOpen: (open: boolean) => void;
  priceMovesOpen: boolean;
  setPriceMovesOpen: (open: boolean) => void;
};

const Context = createContext<UiState | null>(null);

/** The overlays any screen can open: card form, wishlist form, history, welcome, help, price moves. */
export function UiStateProvider({ children }: { children: ReactNode }) {
  const [cardForm, setCardForm] = useState<CardFormTarget | null>(null);
  const [wantForm, setWantForm] = useState<WantFormTarget | null>(null);
  const openWantForm = useCallback((target?: WantFormTarget) => setWantForm(target ?? { mode: "add" }), []);
  const closeWantForm = useCallback(() => setWantForm(null), []);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [priceMovesOpen, setPriceMovesOpen] = useState(false);
  const openCardForm = useCallback((target?: CardFormTarget) => setCardForm(target ?? { mode: "add" }), []);
  const closeCardForm = useCallback(() => setCardForm(null), []);
  const value = useMemo(
    () => ({
      wantForm,
      openWantForm,
      closeWantForm,
      cardForm,
      openCardForm,
      closeCardForm,
      historyOpen,
      setHistoryOpen,
      welcomeOpen,
      setWelcomeOpen,
      helpOpen,
      setHelpOpen,
      priceMovesOpen,
      setPriceMovesOpen,
    }),
    [
      wantForm,
      openWantForm,
      closeWantForm,
      cardForm,
      openCardForm,
      closeCardForm,
      historyOpen,
      welcomeOpen,
      helpOpen,
      priceMovesOpen,
    ],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- the hook belongs with its provider
export function useUiState(): UiState {
  const value = useContext(Context);
  if (!value) throw new Error("useUiState() outside <UiStateProvider>");
  return value;
}
