import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Bootstrap and the skeleton sheet are imported by index.css, into a cascade
// layer under the app's own rules (see its top).
import "./index.css";
import i18n, { languageCode, loadLanguage } from "./i18n";
import { App } from "./App";
import { installStaleChunkRecovery } from "./lib/staleChunk";
import { installErrorReport, reportAppError } from "./lib/errorReport";
import { isDemo } from "./demo/demoMode";
import { queryClient } from "./lib/queryClient";

// Before anything renders: a route imported after a deploy can no longer be fetched, and this reloads onto the new build.
installStaleChunkRecovery();
installErrorReport();

const render = () =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );

/** The reader's language and, in the demo only, its made-up account in memory: both before the first screen reads them. */
async function start() {
  const [, demo] = await Promise.all([loadLanguage(languageCode(i18n.resolvedLanguage)), isDemo() ? import("./demo/demoSession") : null]);
  demo?.startDemo(i18n, queryClient);
  render();
}

// Neither came and the one reload was spent: the first screen (index.html) says so and offers another try.
start().catch((error: unknown) => {
  document.documentElement.setAttribute("data-start", "failed");
  reportAppError(error);
});
