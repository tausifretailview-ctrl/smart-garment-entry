import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { fetchGroupShops, type GroupShop } from "@/lib/data/groupShops";

const NONE: GroupShop[] = [];

/** This shop and every other shop where this login is admin (All Shops). [] when off. */
export function useGroupShops(enabled: boolean): GroupShop[] {
  const { currentOrganization } = useOrganization();
  const org = currentOrganization;
  const { data } = useQuery({
    queryKey: ["group-shops", org?.id],
    enabled: enabled && !!org?.id,
    staleTime: 10 * 60_000,
    queryFn: () => fetchGroupShops(supabase as never, { id: org!.id, name: org!.name, slug: org!.slug }),
  });
  return enabled ? data ?? NONE : NONE;
}
