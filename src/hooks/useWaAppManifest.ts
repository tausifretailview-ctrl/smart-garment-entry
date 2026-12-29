import { useLayoutEffect } from "react";
import { applyWaAppPwaManifest } from "@/lib/orgPwaManifest";
import { resetDeferredInstallPrompt } from "@/hooks/useInstallPrompt";

/**
 * While a screen of the WhatsApp phone app is open, the page's install manifest is the shop's
 * "Ezzy Messages" (green icon, opens /{org}/whatsapp-app), so "Install" adds that app.
 */
export function useWaAppManifest(orgSlug: string | null | undefined, orgName?: string | null): void {
  useLayoutEffect(() => {
    if (!orgSlug) return;
    resetDeferredInstallPrompt();
    const restore = applyWaAppPwaManifest(orgSlug, orgName);
    return () => {
      restore();
      resetDeferredInstallPrompt();
    };
  }, [orgSlug, orgName]);
}
