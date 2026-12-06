// First on purpose: the Android app's file saving must be in place before the PDF library loads.
import "@/lib/nativeDownloads";
// Android app: Print buttons make a PDF (no print window in a WebView).
import "@/lib/nativePrint";
import { installAuthRefreshGuard } from "@/lib/authRefreshGuard";
import { installStockWriteWatch } from "@/lib/liveStockRefresh";
import { reportUnhandledRejection } from "@/lib/unhandledRejectionReport";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import ErrorBoundary from "./components/ErrorBoundary";
import { initNativeShell } from "@/hooks/useNativeApp";
import { initForceDesktopViewPreference } from "@/lib/desktopViewPreference";
import { initUIScale } from "@/components/UIScaleSelector";
import { initBootSplashWatchdog } from "@/lib/appBootSplash";
import { recoverElectronOAuthErrorPage } from "@/lib/electronOAuthRecovery";
import { initElectronViewportSync } from "@/lib/electronViewportSync";
import { ensurePosAppSession } from "@/lib/posCartPersistence";
import { initScrollWheelFix } from "@/lib/scrollWheel";
import { initAppTheme } from "@/lib/appTheme";
import { initMainThreadViolationProbe } from "@/lib/mainThreadViolationProbe";
import { recordPageLoad } from "@/lib/reloadReason";

recordPageLoad();
// Stock screens in other browser tabs follow this tab's saves (liveStockRefresh.ts).
installStockWriteWatch();
recoverElectronOAuthErrorPage();
initMainThreadViolationProbe();

initAppTheme();
initForceDesktopViewPreference();
initUIScale();
initElectronViewportSync();
ensurePosAppSession();
initScrollWheelFix();
void initNativeShell();
initBootSplashWatchdog();

declare global {
  interface Window {
    __pwaInstallPrompt?: Event;
  }
}
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  window.__pwaInstallPrompt = e;
  window.dispatchEvent(new Event("ezzy-pwa-prompt-ready"));
});

window.addEventListener("unhandledrejection", (event) => {
  console.error("Unhandled promise rejection:", event.reason);
  // Make it visible to support (Admin Health): deduped, capped, page-file errors skipped.
  reportUnhandledRejection(event.reason);
});

window.addEventListener("error", (event) => {
  console.error("Uncaught error:", event.error);
});

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
