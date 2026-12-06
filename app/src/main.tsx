import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/theme/index.css";
import "@/i18n";
import { createTauriCore, type CoreApi } from "@/api/core";
import { createFakeCore, isScenario } from "@/api/fake";
import { App } from "@/App";
import { lockWebViewChrome } from "@/lib/desktop";
import { forwardErrorsToLog } from "@/lib/forwardErrors";

/**
 * The web build runs on the simulated core; `?scenario=…` picks the state to reproduce and
 * `?path=…` the screen to open (the router keeps its history in memory, not in the URL).
 */
const params = new URLSearchParams(window.location.search);
const initialPath = __FAKE_CORE__ ? (params.get("path") ?? undefined) : undefined;

function createCore(): CoreApi {
  if (__FAKE_CORE__) {
    const scenario = params.get("scenario");
    // `?importStep=ms` slows simulated imports, for tests that act while one runs.
    const importStep = Number(params.get("importStep")) || undefined;
    return createFakeCore({ scenario: isScenario(scenario) ? scenario : "default", importStep });
  }
  forwardErrorsToLog();
  if (import.meta.env.PROD) lockWebViewChrome();
  return createTauriCore();
}

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");

createRoot(root).render(
  <StrictMode>
    <App core={createCore()} initialPath={initialPath} />
  </StrictMode>,
);
