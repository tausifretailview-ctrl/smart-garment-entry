import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { countTransfersToAccept } from "@/lib/data/groupShops";

export const TRANSFERS_TO_ACCEPT_KEY = "stock-transfers-to-accept-count";

/**
 * Stock transfers sent to this shop and not accepted yet (menu badge on Stock Transfer). One
 * small count read a minute while the browser tab is in front, and on focus. 0 when off.
 */
export function useTransfersToAccept(enabled: boolean): number {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const { data } = useQuery({
    queryKey: [TRANSFERS_TO_ACCEPT_KEY, orgId],
    enabled: enabled && !!orgId,
    queryFn: () => countTransfersToAccept(supabase as never, orgId!),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: false,
  });
  return enabled ? data ?? 0 : 0;
}

