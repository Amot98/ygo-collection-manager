import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { ServerCrash } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CoreApi } from "@/api/core";
import { CoreProvider } from "@/api/CoreProvider";
import { useThemeLibrary, useSettings } from "@/api/queries";
import { EmptyState } from "@/components/feedback/EmptyState";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createAppRouter } from "@/router";
import { ThemeSync } from "@/theme/ThemeSync";

export function App({ core, initialPath }: { core: CoreApi; initialPath?: string }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }),
  );
  const [router] = useState(() => createAppRouter(initialPath));

  return (
    <CoreProvider core={core}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={400}>
          <Boot>
            <RouterProvider router={router} />
          </Boot>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </CoreProvider>
  );
}

/** Nothing renders before the preferences and custom themes are known: no flash of the wrong
 * theme or language. Custom themes that fail to load do not block: the built-in ones remain. */
function Boot({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const settings = useSettings();
  const themes = useThemeLibrary();
  // Only the first answer is waited for: a later « Réessayer » must not unmount the window.
  const [themesSettled, setThemesSettled] = useState(false);
  if (!themesSettled && !themes.isPending) setThemesSettled(true);

  if (settings.isPending || (!themesSettled && settings.isSuccess)) {
    return (
      <p role="status" className="flex items-center gap-2 p-6 text-body text-fg-secondary">
        <Spinner />
        {t("states.loading")}
      </p>
    );
  }
  if (settings.isError) {
    return (
      <main className="flex min-h-screen items-center justify-center p-8">
        <EmptyState
          role="alert"
          tone="error"
          icon={ServerCrash}
          title={t("states.coreUnavailable")}
          actions={
            <Button onClick={() => void settings.refetch()} loading={settings.isFetching}>
              {t("states.retry")}
            </Button>
          }
        >
          <p>{t("states.coreUnavailableBody")}</p>
        </EmptyState>
      </main>
    );
  }
  return (
    <>
      <ThemeSync settings={settings.data} />
      {children}
    </>
  );
}
