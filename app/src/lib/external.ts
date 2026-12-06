import { openUrl } from "@tauri-apps/plugin-opener";

/**
 * Opens a link in the user's browser. The capabilities (src-tauri/capabilities/default.json) allow
 * only Cardmarket and the sources credited in Aide; anything else is refused by the shell. The web
 * build opens a new tab instead.
 */
export function openExternal(url: string) {
  if (__FAKE_CORE__) {
    window.open(url, "_blank", "noopener");
    return;
  }
  void openUrl(url);
}
