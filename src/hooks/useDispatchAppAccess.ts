import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { isMissingDispatchAppSql } from "@/lib/dispatchApp";

// SQL 201 columns (employees.dispatch_app_access / dispatch_app_only) are not in the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const dispatchAppAccessKey = (userId?: string, orgId?: string) => ["dispatch-app-access", userId, orgId];

export interface DispatchAppStaff {
  employeeId: string;
  employeeName: string;
  /** Employee Master: "This login opens only the Dispatch app". */
  appOnly: boolean;
  /** The same employee also has the Field Sales, Production or Leads app. */
  otherApp: boolean;
}

/**
 * The signed-in login's Dispatch app access in this shop: its Employee Master row with
 * "Dispatch App Access" on. null = no such access (or SQL 201 not run).
 */
export function useDispatchAppAccess(orgId?: string, enabled = true) {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: dispatchAppAccessKey(user?.id, orgId),
    enabled: !!user?.id && !!orgId && enabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<DispatchAppStaff | null> => {
      const { data, error } = await db
        .from("employees")
        .select("*")
        .eq("organization_id", orgId)
        .eq("user_id", user?.id)
        .eq("dispatch_app_access", true)
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle();
      if (error) {
        if (isMissingDispatchAppSql(error)) return null;
        // A network error is not "no access": keep the last answer and let the page offer Retry.
        throw error;
      }
      if (!data || (data.status || "active") !== "active") return null;
      return {
        employeeId: String(data.id),
        employeeName: data.employee_name || "",
        appOnly: data.dispatch_app_only !== false,
        otherApp: data.field_sales_access === true || data.mfg_app_access === true || data.leads_app_access === true,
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
 * True for a staff login made for the Dispatch app only (Employee Master: Dispatch App Access
 * on, "only this app" not turned off, no Field Sales / Production app). The rest of the
 * software sends such a login to /{shop}/dispatch-app. `checking` = not known yet.
 */
export function useDispatchOnlyLogin(args: { orgId?: string; role: string | null }) {
  const applies = args.role === "user";
  const { staff, isLoading } = useDispatchAppAccess(args.orgId, applies);
  return {
    dispatchOnly: applies && !!staff && staff.appOnly && !staff.otherApp,
    checking: applies && !!args.orgId && isLoading,
  };
}
