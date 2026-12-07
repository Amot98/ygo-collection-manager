import { useEffect } from "react";
import { useRedo, useUndo } from "@/api/queries";
import type { OpenDeck } from "@/features/decks/session";

const isEditable = (element: EventTarget | null) =>
  element instanceof HTMLElement &&
  (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName));

/**
 * Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo — everywhere but in a text field,
 * whose own undo must keep working. With a deck open, they act on the deck.
 */
export function useUndoShortcuts({
  canUndo,
  canRedo,
  deck = null,
}: {
  canUndo: boolean;
  canRedo: boolean;
  deck?: OpenDeck | null;
}) {
  const undo = useUndo();
  const redo = useRedo();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || isEditable(event.target)) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      event.preventDefault();
      const redoing = key === "y" || event.shiftKey;
      if (redoing && canRedo) {
        if (deck) deck.redo();
        else redo.mutate();
      } else if (!redoing && canUndo) {
        if (deck) deck.undo();
        else undo.mutate();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canUndo, canRedo, undo, redo, deck]);
}
