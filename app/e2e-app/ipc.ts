import { browser } from "@wdio/globals";

/** A core command by name over IPC, as the front's CoreApi calls it; a refusal throws. */
export async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const outcome = (await browser.execute(
    async (name: string, payload: Record<string, unknown>) => {
      type Internals = { invoke: (c: string, a: unknown) => Promise<unknown> };
      const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
      try {
        return { ok: true, value: await internals.invoke(name, payload) };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? `${error.name}: ${error.message}` : JSON.stringify(error),
        };
      }
    },
    command,
    args,
  )) as { ok: boolean; value?: T; error?: unknown };
  if (!outcome.ok) throw new Error(`${command} refused: ${String(outcome.error)}`);
  return outcome.value as T;
}
