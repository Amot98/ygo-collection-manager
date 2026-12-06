import { useEffect } from "react";
import { useRedo, useUndo } from "@/api/queries";

const isEditable = (element: EventTarget | null) =>
  element instanceof HTMLElement &&
  (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName));

/**
 * Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo — everywhere but in a text field,
 * whose own undo must keep working.
 */
export function useUndoShortcuts({ canUndo, canRedo }: { canUndo: boolean; canRedo: boolean }) {
  const undo = useUndo();
  const redo = useRedo();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || isEditable(event.target)) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      event.preventDefault();
      const redoing = key === "y" || event.shiftKey;
      if (redoing && canRedo) redo.mutate();
      else if (!redoing && canUndo) undo.mutate();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canUndo, canRedo, undo, redo]);
}
