import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { currentRouterIndex } from "@/lib/nativeBack";

/**
 * The on-screen Back arrow of a Field Sales page: go back one step when the app has one,
 * else (the page was opened straight from a link or a notification) replace it with `fallbackPath`.
 * Pushing the parent page instead made the phone's Back key bounce between the two pages.
 */
export function useFieldSalesBack(fallbackPath: string) {
  const navigate = useNavigate();
  const { orgNavigate } = useOrgNavigation();
  return useCallback(() => {
    if (currentRouterIndex() > 0) navigate(-1);
    else orgNavigate(fallbackPath, { replace: true });
  }, [navigate, orgNavigate, fallbackPath]);
}
