import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { fetchGroupShops, type GroupShop } from "@/lib/data/groupShops";
import { shopDisplayName } from "@/lib/shopShortName";

const NONE: GroupShop[] = [];

/**
 * This shop and every other shop where this login is admin (All Shops). [] when off.
 * `name` is the name the app shows (the shop's short name when set, src/lib/shopShortName.ts);
 * `fullName` is the shop's registered name.
 */
export function useGroupShops(enabled: boolean): GroupShop[] {
  const { currentOrganization, organizations } = useOrganization();
  const org = currentOrganization;
  const { data } = useQuery({
    queryKey: ["group-shops", org?.id],
    enabled: enabled && !!org?.id,
    staleTime: 10 * 60_000,
    queryFn: () => fetchGroupShops(supabase as never, { id: org!.id, name: org!.name, slug: org!.slug }),
  });
  return useMemo(() => {
    if (!enabled || !data) return NONE;
    // Every shop of the group is one of this login's shops (admin of each): its settings carry
    // the short name.
    const byId = new Map(organizations.map((o) => [o.id, o]));
    return data.map((s) => {
      const known = byId.get(s.id) ?? (s.id === org?.id ? org : undefined);
      return { ...s, fullName: s.name, name: known ? shopDisplayName(known, s.name) : s.name };
    });
  }, [enabled, data, organizations, org]);
}
