import { useQuery } from "@tanstack/react-query";
import { CUSTOMER_GROUP_MAP_QUERY_KEY, customerGroupsFromMap, fetchCustomerGroupMap } from "@/lib/customerAddressGroup";

/** The shop's customer groups (name + count); null when SQL 245 is not run yet. */
export function useCustomerGroups(orgId: string | null | undefined) {
  return useQuery({
    queryKey: [CUSTOMER_GROUP_MAP_QUERY_KEY, orgId],
    queryFn: () => fetchCustomerGroupMap(orgId!),
    enabled: !!orgId,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    select: (map) => (map ? customerGroupsFromMap(map) : null),
  });
}

