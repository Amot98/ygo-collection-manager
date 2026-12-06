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
