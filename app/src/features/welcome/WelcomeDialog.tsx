import { useNavigate } from "@tanstack/react-router";
import { Download, HardDrive, Library, Sparkles } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useAppInfo, useSettings, useStartCatalogueImport, useUpdateSettings } from "@/api/queries";
import { Logo } from "@/components/layout/Logo";
import { useUiState } from "@/components/layout/UiState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";

/**
 * Shown at the first launch and from « Aide et bienvenue »: what ygo is, where the
 * data lives, and the first step — importing the catalogue — one click away.
 */
export function WelcomeDialog() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { welcomeOpen, setWelcomeOpen } = useUiState();
  const settings = useSettings();
  const info = useAppInfo();
  const update = useUpdateSettings();
  const start = useStartCatalogueImport();

  useEffect(() => {
    if (settings.data && !settings.data.welcomeSeen) setWelcomeOpen(true);
  }, [settings.data, setWelcomeOpen]);

  const close = () => {
    setWelcomeOpen(false);
    if (settings.data && !settings.data.welcomeSeen) update.mutate({ welcomeSeen: true });
  };

  const points = [
    { icon: Library, text: t("welcome.goal") },
    { icon: HardDrive, text: t("welcome.local", { dir: info.data?.dataDir ?? "~/.ygo" }) },
    { icon: Sparkles, text: t("welcome.firstStep") },
  ];

  return (
    <Dialog open={welcomeOpen} onOpenChange={(open) => (open ? setWelcomeOpen(true) : close())}>
      <DialogContent
        width="md"
        title={
          <span className="flex items-center gap-3">
            <Logo />
            {t("welcome.title")}
          </span>
        }
        description={t("welcome.subtitle")}
        footer={
          <>
            <Button variant="text" onClick={close}>
              {t("welcome.later")}
            </Button>
            <Button
              size="lg"
              loading={start.isPending}
              onClick={() =>
                start.mutate(
                  { scope: "CATALOGUE", setCode: null, passcode: null, force: false },
                  {
                    onSettled: () => {
                      close();
                      void navigate({ to: "/settings/$tab", params: { tab: "data" } });
                    },
                  },
                )
              }
            >
              <Download aria-hidden className="size-5" />
              {t("welcome.importCatalogue")}
            </Button>
          </>
        }
      >
        <ul className="flex flex-col gap-4">
          {points.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/12 text-primary-text">
                <Icon aria-hidden className="size-5" />
              </span>
              <span className="pt-1.5 text-body">{text}</span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
