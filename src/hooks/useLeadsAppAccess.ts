import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { isMissingLeadsAppSql } from "@/lib/leadsApp";

// SQL 233 columns (employees.leads_app_…) are not in the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const leadsAppAccessKey = (userId?: string, orgId?: string) => ["leads-app-access", userId, orgId];

export interface LeadsAppStaff {
  employeeId: string;
  employeeName: string;
  /** "Leads App Access" is on (an owner's own row can be read without it). */
  hasAccess: boolean;
  /** Employee Master: "This login opens only the Leads app". */
  appOnly: boolean;
  /** Employee Master: "Can see all leads". */
  seeAll: boolean;
  /** Highest discount % on a quotation; null = no limit. */
  maxDiscount: number | null;
  /** The same employee also has the Field Sales, Production or Dispatch app. */
  otherApp: boolean;
}

/** The signed-in login's own row in Employee Master of this shop; null = none (or SQL 233 not run). */
export function useLeadsAppAccess(orgId?: string, enabled = true) {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: leadsAppAccessKey(user?.id, orgId),
    enabled: !!user?.id && !!orgId && enabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<LeadsAppStaff | null> => {
      const { data, error } = await db
        .from("employees")
        .select("*")
        .eq("organization_id", orgId)
        .eq("user_id", user?.id)
        .is("deleted_at", null)
        .limit(5);
      if (error) {
        if (isMissingLeadsAppSql(error)) return null;
        // A network error is not "no access": keep the last answer and let the page offer Retry.
        throw error;
      }
      const rows = ((data ?? []) as Record<string, unknown>[]).filter((r) => (r.status || "active") === "active");
      const row = rows.find((r) => r.leads_app_access === true) ?? rows[0];
      if (!row) return null;
      return {
        employeeId: String(row.id),
        employeeName: String(row.employee_name ?? ""),
        hasAccess: row.leads_app_access === true,
        appOnly: row.leads_app_only !== false,
        seeAll: row.leads_app_see_all === true,
        maxDiscount: row.leads_app_max_discount == null ? null : Number(row.leads_app_max_discount),
        otherApp: row.field_sales_access === true || row.mfg_app_access === true || row.dispatch_app_access === true,
      };
    },
  });
  return {
    staff: q.data ?? null,
    isLoading: q.isLoading && q.fetchStatus !== "idle",
    loadFailed: !!q.error && q.data === undefined,
    retry: () => void q.refetch(),
  };
}

/**
 * True for a staff login made for the Leads app only (Employee Master: Leads App Access on,
 * "only this app" not turned off, no other phone app). The rest of the software sends such a
 * login to /{shop}/leads-app. `checking` = not known yet.
 */
export function useLeadsOnlyLogin(args: { orgId?: string; role: string | null }) {
  const applies = args.role === "user";
  const { staff, isLoading } = useLeadsAppAccess(args.orgId, applies);
  return {
    leadsOnly: applies && !!staff && staff.hasAccess && staff.appOnly && !staff.otherApp,
    checking: applies && !!args.orgId && isLoading,
  };
}
