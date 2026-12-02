import type { ReactNode } from "react";
import { AppBootSplash } from "@/components/AppBootSplash";

/**
 * Full-viewport placeholder while Sales/Purchase bill JS chunk loads (Windows WebView). `hint`:
 * the "taking longer / Reload app" line (SlowOutletLoadHint), so a stalled load is never a dead end.
 */
export function EntryBillLoadingFallback({ hint }: { hint?: ReactNode } = {}) {
  return <AppBootSplash message="Loading bill screen…">{hint}</AppBootSplash>;
}
