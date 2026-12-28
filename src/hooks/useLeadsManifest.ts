import { useLayoutEffect } from "react";
import { applyLeadsPwaManifest } from "@/lib/orgPwaManifest";
import { resetDeferredInstallPrompt } from "@/hooks/useInstallPrompt";

/**
 * While a Leads app screen is open, the page's install manifest is the shop's Leads app (violet
 * icon, opens /{org}/leads-app), so "Install" adds that app and not the owner app.
 */
export function useLeadsManifest(orgSlug: string | null | undefined, orgName?: string | null): void {
  useLayoutEffect(() => {
    if (!orgSlug) return;
    resetDeferredInstallPrompt();
    const restore = applyLeadsPwaManifest(orgSlug, orgName);
    return () => {
      restore();
      resetDeferredInstallPrompt();
    };
  }, [orgSlug, orgName]);
}
