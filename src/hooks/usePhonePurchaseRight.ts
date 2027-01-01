import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { fetchPurchaseRight, type PurchaseRight } from "@/lib/fieldSalesPurchaseSetting";

/**
 * May this login add purchase bills on the phone? Asked from the database (the save checks the
 * same function): owner / manager always; a salesman when Settings → Sale is on and he is ticked.
 */
export function usePhonePurchaseRight(enabled = true) {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const orgId = currentOrganization?.id;
  const query = useQuery<PurchaseRight>({
    queryKey: ["phone-purchase-right", orgId, user?.id],
    enabled: enabled && !!orgId && !!user?.id,
    queryFn: () => fetchPurchaseRight(orgId!),
    staleTime: 60_000,
  });
  return { right: query.data, failed: query.data === undefined && !!query.error, retry: () => void query.refetch() };
}
