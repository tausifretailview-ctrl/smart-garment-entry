import { useMemo } from "react";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useGroupShops } from "@/hooks/useGroupShops";
import { shopDisplayName } from "@/lib/shopShortName";
import type { DayEndShop } from "@/components/reports/DayEndReportDialog";

/**
 * Shops in the Day-End Sales Report's shop dropdown: this shop first, then every other shop this
 * login can open as admin or manager (Patel R Choice, Dec 2026: kanu@ is manager in all their
 * shops and picks any shop's Day-End report), plus an admin's All Shops (get_sibling_shops).
 * A plain "user" login sees only this shop.
 */
export function useDayEndShops(): DayEndShop[] {
  const { currentOrganization, organizations, organizationRole } = useOrganization();
  const canPick = organizationRole === "admin" || organizationRole === "manager";
  const groupShops = useGroupShops(organizationRole === "admin");
  return useMemo(() => {
    if (!currentOrganization) return [];
    const own = groupShops.find((s) => s.id === currentOrganization.id);
    const first: DayEndShop = {
      id: currentOrganization.id,
      name: own?.name ?? shopDisplayName(currentOrganization, currentOrganization.name),
    };
    if (!canPick) return [first];
    const others = new Map<string, DayEndShop>();
    for (const o of organizations) {
      if (o.id === first.id || o.is_suspended) continue;
      if (o.organization_type && o.organization_type !== "business") continue;
      if (o.member_role !== "admin" && o.member_role !== "manager") continue;
      others.set(o.id, { id: o.id, name: shopDisplayName(o, o.name) });
    }
    for (const s of groupShops) if (s.id !== first.id && !others.has(s.id)) others.set(s.id, { id: s.id, name: s.name });
    const rest = [...others.values()].sort((a, b) => a.name.localeCompare(b.name));
    return [first, ...rest];
  }, [currentOrganization, organizations, groupShops, canPick]);
}
