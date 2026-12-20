import { useLayoutEffect } from "react";
import { applyDispatchPwaManifest } from "@/lib/orgPwaManifest";
import { resetDeferredInstallPrompt } from "@/hooks/useInstallPrompt";

/**
 * While a Dispatch app screen is open, the page's install manifest is the shop's Dispatch app
 * (green icon, opens /{org}/dispatch-app), so "Install" adds that app and not the owner app.
 */
export function useDispatchManifest(orgSlug: string | null | undefined, orgName?: string | null): void {
  useLayoutEffect(() => {
    if (!orgSlug) return;
    resetDeferredInstallPrompt();
    const restore = applyDispatchPwaManifest(orgSlug, orgName);
    return () => {
      restore();
      resetDeferredInstallPrompt();
    };
  }, [orgSlug, orgName]);
}
