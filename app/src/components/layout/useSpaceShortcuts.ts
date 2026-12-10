import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

/** The spaces in the order the sidebar shows them: Ctrl+1, Ctrl+2, Ctrl+3. */
export const SPACE_SHORTCUTS = [
  { to: "/collection", keys: "Control+1" },
  { to: "/database", keys: "Control+2" },
  { to: "/decks", keys: "Control+3" },
] as const;

/**
 * Ctrl/Cmd+1, 2 and 3 open Collection, Database and Decks, as their links in the sidebar do —
 * from a text field too, where these keys type nothing. The physical key is read (`code`), so
 * an AZERTY keyboard, whose 1 key gives « & », works the same. Not while a dialog is open.
 */
export function useSpaceShortcuts() {
  const navigate = useNavigate();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      const digit = /^(?:Digit|Numpad)([1-3])$/.exec(event.code)?.[1];
      const space = digit ? SPACE_SHORTCUTS[Number(digit) - 1] : undefined;
      if (!space) return;
      if (document.querySelector("[role=dialog][data-state=open]")) return;
      event.preventDefault();
      void navigate({ to: space.to });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);
}
