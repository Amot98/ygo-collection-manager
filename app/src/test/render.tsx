import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import type { CoreApi } from "@/api/core";
import { CoreProvider } from "@/api/CoreProvider";
import { TooltipProvider } from "@/components/ui/tooltip";

/** A component with what every screen has around it: a core, a query cache, tooltips. */
export function renderWithCore(ui: ReactNode, core: CoreApi) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <CoreProvider core={core}>
      <QueryClientProvider client={client}>
        <TooltipProvider>{ui}</TooltipProvider>
      </QueryClientProvider>
    </CoreProvider>,
  );
}
