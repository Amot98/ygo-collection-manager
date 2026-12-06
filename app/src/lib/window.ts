import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * The window's close button. `onCloseRequest` is asked first: if it returns false the window stays
 * open (an import is running and the user has not confirmed), and `closeWindow` closes it for good
 * once they have.
 *
 * The web build has no window: tests close it through `window.__ygoRequestClose()`, which runs
 * the same guard and reports whether the window would have closed.
 */
export function onCloseRequest(guard: () => boolean): () => void {
  if (__FAKE_CORE__) {
    const target = window as unknown as { __ygoRequestClose?: () => boolean };
    target.__ygoRequestClose = () => guard();
    return () => delete target.__ygoRequestClose;
  }
  let stop: (() => void) | undefined;
  let stopped = false;
  void getCurrentWindow()
    .onCloseRequested((event) => {
      if (!guard()) event.preventDefault();
    })
    .then((unlisten) => (stopped ? unlisten() : (stop = unlisten)));
  return () => {
    stopped = true;
    stop?.();
  };
}

export function closeWindow() {
  if (__FAKE_CORE__) {
    (window as unknown as { __ygoClosed?: boolean }).__ygoClosed = true;
    return;
  }
  // destroy(), not close(): close() would ask the guard again.
  void getCurrentWindow().destroy();
}
