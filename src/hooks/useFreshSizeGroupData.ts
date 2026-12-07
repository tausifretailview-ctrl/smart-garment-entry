import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "@/contexts/OrganizationContext";
import { refreshSizeGroupsCache } from "@/lib/data/sizeGroups";
import { refreshOrgSettingsCache } from "@/hooks/useSettings";

/**
 * Size Stock and the Field Sales order search split a product by the shop's size groups
 * (src/utils/stockSearchGrouping.ts). Both lists are cached for 5 minutes, so a size group or the
 * "Show each size group … as its own search result" option just changed on another device was
 * not seen yet (Dec 2026: DEMO made groups 1-6 and 7-11, the phone still showed 1-11 together).
 * When the screen opens, read the size groups and the settings row again (two small reads).
 */
export function useFreshSizeGroupData(active: boolean) {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  useEffect(() => {
    if (!active || !orgId) return;
    void refreshSizeGroupsCache(queryClient, orgId);
    void refreshOrgSettingsCache(queryClient, orgId);
  }, [active, orgId, queryClient]);
}
