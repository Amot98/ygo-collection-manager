import { error as logError } from "@tauri-apps/plugin-log";

/**
 * Sends the front's uncaught errors to the application log (~/.ygo/logs), so one file holds
 * everything a bug report needs. Desktop build only; the web build has no log plugin.
 */
export function forwardErrorsToLog(): void {
  window.addEventListener("error", (event) => {
    void logError(`[front] ${event.message} at ${event.filename}:${event.lineno}`);
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason =
      event.reason instanceof Error ? (event.reason.stack ?? event.reason.message) : String(event.reason);
    void logError(`[front] unhandled rejection: ${reason}`);
  });
}
