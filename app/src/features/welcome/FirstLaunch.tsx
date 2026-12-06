import { useNavigate } from "@tanstack/react-router";
import { Download, FileUp, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStartCatalogueImport } from "@/api/queries";
import { EmptyState } from "@/components/feedback/EmptyState";
import { Button } from "@/components/ui/button";

/** An empty catalogue: the three steps and the way to start. */
export function FirstLaunch() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const start = useStartCatalogueImport();
  const steps = t("states.steps", { returnObjects: true }) as string[];
  return (
    <EmptyState
      tone="accent"
      icon={Sparkles}
      title={t("states.emptyCatalogue")}
      actions={
        <>
          <Button
            size="lg"
            loading={start.isPending}
            onClick={() =>
              start.mutate(
                { scope: "CATALOGUE", setCode: null, passcode: null, force: false },
                { onSettled: () => void navigate({ to: "/settings/$tab", params: { tab: "data" } }) },
              )
            }
          >
            <Download aria-hidden className="size-5" />
            {t("welcome.importCatalogue")}
          </Button>
          <Button
            size="lg"
            variant="outlined"
            onClick={() => void navigate({ to: "/settings/$tab", params: { tab: "collection" } })}
          >
            <FileUp aria-hidden className="size-5" />
            {t("states.importCsv")}
          </Button>
        </>
      }
    >
      <p>{t("states.emptyCatalogueBody")}</p>
      <ol className="mt-2 flex justify-center gap-6">
        {steps.map((step, i) => (
          <li key={step} className="flex items-center gap-2 text-body-strong text-fg">
            <span className="inline-flex size-6 items-center justify-center rounded-full bg-accent/15 text-caption text-accent-text tabular-nums">
              {i + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
    </EmptyState>
  );
}
