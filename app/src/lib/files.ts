import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open, save } from "@tauri-apps/plugin-dialog";

type Filter = { name: string; extensions: string[] };

/**
 * The native file dialogs. The web build (simulated core) has none: it asks for a path in a
 * prompt, which the browser tests answer — the simulated core keeps « files » in memory by path.
 *
 * `fallback` is what the prompt proposes; `defaultPath`, where the native dialog opens.
 */
export async function pickFileToOpen(
  filters: Filter[],
  fallback: string,
  defaultPath?: string,
): Promise<string | null> {
  if (__FAKE_CORE__) return window.prompt(filters[0]?.name ?? "", defaultPath ?? fallback);
  const picked = await open({ multiple: false, directory: false, filters, defaultPath });
  return typeof picked === "string" ? picked : null;
}

/**
 * Several files at once, from the native dialog. The web build's prompt takes their paths
 * separated by « ; ».
 */
export async function pickFilesToOpen(filters: Filter[], fallback: string[]): Promise<string[]> {
  if (__FAKE_CORE__) {
    const answer = window.prompt(filters[0]?.name ?? "", fallback.join(";"));
    return answer
      ? answer
          .split(";")
          .map((p) => p.trim())
          .filter(Boolean)
      : [];
  }
  const picked = await open({ multiple: true, directory: false, filters });
  return Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
}

/**
 * Files dropped on the window, for as long as the returned function is not called: `over` while
 * files are dragged over it, `drop` with their paths. The window gives real paths; the web build
 * has only names, which the simulated core recognises.
 */
export function onFilesDropped(handlers: { over: (over: boolean) => void; drop: (paths: string[]) => void }) {
  if (__FAKE_CORE__) {
    const carriesFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes("Files"));
    const over = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      handlers.over(true);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) handlers.over(false);
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      handlers.over(false);
      const names = [...(event.dataTransfer?.files ?? [])].map((file) => file.name);
      if (names.length) handlers.drop(names);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }
  let unlisten: (() => void) | null = null;
  let stopped = false;
  void getCurrentWebview()
    .onDragDropEvent(({ payload }) => {
      if (payload.type === "enter" || payload.type === "over") handlers.over(true);
      else if (payload.type === "leave") handlers.over(false);
      else {
        handlers.over(false);
        if (payload.paths.length) handlers.drop(payload.paths);
      }
    })
    .then((stop) => {
      if (stopped) stop();
      else unlisten = stop;
    });
  return () => {
    stopped = true;
    unlisten?.();
  };
}

export async function pickFileToSave(filters: Filter[], defaultPath: string): Promise<string | null> {
  if (__FAKE_CORE__) return window.prompt(filters[0]?.name ?? "", defaultPath);
  return save({ filters, defaultPath });
}

/** A folder, from the native folder picker (a prompt in the web build). */
export async function pickFolder(fallback: string): Promise<string | null> {
  if (__FAKE_CORE__) return window.prompt("", fallback);
  const picked = await open({ multiple: false, directory: true });
  return typeof picked === "string" ? picked : null;
}
