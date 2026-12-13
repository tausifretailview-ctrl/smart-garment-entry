import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import {
  hasAnyMfgProcess,
  NO_MFG_PROCESS_ACCESS,
  parseMfgProcessAccess,
  type MfgProcessAccess,
} from "@/utils/manufacturing";

// Process logins of the Production app (SQL 179: employees.mfg_app_access / mfg_processes).
// The new columns are not in the generated Supabase types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const SQL179_HINT = "Run SQL 179 (manufacturing process logins) in the database to use this.";

/** True when the error says SQL 179 (employees.mfg_app_access / mfg_processes) is not run yet. */
export function isMissingMfgAccessColumn(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null;
  if (!err) return false;
  return /mfg_app_access|mfg_processes/i.test(err.message || "")
    && (err.code === "42703" || err.code === "PGRST204" || /does not exist|could not find|schema cache/i.test(err.message || ""));
}

export const mfgStaffAccessKey = (userId?: string, orgId?: string) => ["mfg-staff-access", userId, orgId];

export interface MfgStaffAccess {
  employeeId: string;
  employeeName: string;
  access: MfgProcessAccess;
  /** The same employee also has the Field Sales app. */
  fieldSales: boolean;
}

/**
 * The signed-in login's Production app access in this shop: its Employee Master row with
 * "Production app" on, and the processes ticked for it. null = no such access (or SQL 179 not run).
 */
export function useMfgStaffAccess(orgId?: string, enabled = true) {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: mfgStaffAccessKey(user?.id, orgId),
    enabled: !!user?.id && !!orgId && enabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<MfgStaffAccess | null> => {
      const { data, error } = await db
        .from("employees")
        .select("id, employee_name, status, field_sales_access, mfg_app_access, mfg_processes")
        .eq("organization_id", orgId)
        .eq("user_id", user?.id)
        .eq("mfg_app_access", true)
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle();
      if (error) {
        if (isMissingMfgAccessColumn(error)) return null;
        // A network error is not "no access": keep the last answer and let the page offer Retry.
        throw error;
      }
      if (!data || (data.status || "active") !== "active") return null;
      const access = parseMfgProcessAccess(data.mfg_processes);
      if (!hasAnyMfgProcess(access)) return null;
      return {
        employeeId: String(data.id),
        employeeName: data.employee_name || "",
        access,
        fieldSales: data.field_sales_access === true,
      };
    },
  });
  return {
    staff: q.data ?? null,
    access: q.data?.access ?? NO_MFG_PROCESS_ACCESS,
    isLoading: q.isLoading && q.fetchStatus !== "idle",
    loadFailed: !!q.error && q.data === undefined,
    retry: () => void q.refetch(),
  };
}

/**
 * True for a staff login that may open only the Production app (Employee Master: Production
 * app on, "only this app" not turned off, no Field Sales). The rest of the software sends such
 * a login to /{shop}/production. `checking` = not known yet (do not draw the shop's screens).
 */
export function useProductionOnlyLogin(args: { orgId?: string; role: string | null; featureOn: boolean }) {
  const applies = args.role === "user" && args.featureOn;
  const { staff, isLoading } = useMfgStaffAccess(args.orgId, applies);
  return {
    productionOnly: applies && !!staff && staff.access.appOnly && !staff.fieldSales,
    checking: applies && !!args.orgId && isLoading,
  };
}
