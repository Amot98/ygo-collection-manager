/**
 * The one door to the core.
 *
 * `CoreApi` is the shape of the generated `commands` (src/bindings.ts): when a command changes in
 * Rust, every implementation here — the real one and the simulated one — stops compiling until it
 * follows. Components never import `bindings.ts` or `invoke` directly; they get a `CoreApi` from
 * `CoreProvider`, which is what lets tests and `npm run dev:web` swap the core without touching a
 * screen.
 */
import {
  commands,
  events,
  type AppError,
  type ErrorCode,
  type FieldError,
  type ImportJob_Serialize as ImportJob,
  type UpdateProgress_Serialize as UpdateProgress,
} from "@/bindings";
import { convertFileSrc } from "@tauri-apps/api/core";

type Commands = typeof commands;

/** Where the window loads artwork from: the core's protocol, or nothing in the web build. */
export function artworkUrl(passcode: number): string | null {
  return __FAKE_CORE__ ? null : convertFileSrc(String(passcode), "ygo");
}

/** Every command, minus Tauri's optional trailing `InvokeOptions`, plus the core's events. */
export type CoreApi = {
  [K in keyof Commands]: Commands[K] extends (...args: infer A) => infer R
    ? (...args: DropInvokeOptions<A>) => R
    : never;
} & {
  /** Import progress pushed by the core; resolves to the unsubscribe function. */
  onImportJobUpdated(listener: (job: ImportJob) => void): Promise<() => void>;
  /** What waits in « Photos à valider » changed (a photo appeared or was read). */
  onScanInboxUpdated(listener: () => void): Promise<() => void>;
  /** Bytes of a new version downloaded so far, while `installUpdate` runs. */
  onUpdateProgress(listener: (progress: UpdateProgress) => void): Promise<() => void>;
};

type DropInvokeOptions<A extends unknown[]> = A extends [...infer Rest, (infer Last)?]
  ? Last extends { headers?: unknown } | undefined
    ? Rest
    : A
  : A;

/** A refusal from the core, typed: screens branch on `code`, never on `message`. */
export class CoreError extends Error {
  readonly code: ErrorCode;
  readonly fields: FieldError[];

  constructor(error: AppError) {
    super(error.message);
    this.name = "CoreError";
    this.code = error.code;
    this.fields = error.fields ?? [];
  }
}

export const isAppError = (value: unknown): value is AppError =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as AppError).code === "string" &&
  typeof (value as AppError).message === "string";

/**
 * Anything that is not an `AppError` — the IPC itself failing, a panic in a command — becomes
 * `INTERNAL`, so callers handle exactly one error type.
 */
export function toCoreError(value: unknown): CoreError {
  if (value instanceof CoreError) return value;
  if (isAppError(value)) return new CoreError(value);
  const message = value instanceof Error ? value.message : String(value);
  return new CoreError({ code: "INTERNAL", message, fields: [] });
}

/** The real core: the generated commands, with errors normalised to `CoreError`. */
export function createTauriCore(): CoreApi {
  const wrapped = {} as Record<string, (...args: unknown[]) => Promise<unknown>>;
  for (const [name, command] of Object.entries(commands)) {
    wrapped[name] = async (...args: unknown[]) => {
      try {
        return await (command as (...a: unknown[]) => Promise<unknown>)(...args);
      } catch (error) {
        throw toCoreError(error);
      }
    };
  }
  const onImportJobUpdated: CoreApi["onImportJobUpdated"] = (listener) =>
    events.importJobUpdated.listen((event) => listener(event.payload));
  const onUpdateProgress: CoreApi["onUpdateProgress"] = (listener) =>
    events.updateProgress.listen((event) => listener(event.payload));
  const onScanInboxUpdated: CoreApi["onScanInboxUpdated"] = (listener) =>
    events.scanInboxUpdated.listen(() => listener());
  return { ...(wrapped as unknown as CoreApi), onImportJobUpdated, onScanInboxUpdated, onUpdateProgress };
}
