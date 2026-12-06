import { createContext, useContext, type ReactNode } from "react";
import type { CoreApi } from "@/api/core";

const CoreContext = createContext<CoreApi | null>(null);

export function CoreProvider({ core, children }: { core: CoreApi; children: ReactNode }) {
  return <CoreContext.Provider value={core}>{children}</CoreContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- the hook belongs with its provider
export function useCore(): CoreApi {
  const core = useContext(CoreContext);
  if (!core) throw new Error("useCore() outside <CoreProvider>");
  return core;
}
