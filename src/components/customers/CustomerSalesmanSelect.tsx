/**
 * Customer Master → Salesman (SQL 168): the Field Sales salesman a customer belongs to. With
 * Settings → Sale → "Salesmen see only their own customers" on, only that salesman (and those
 * allowed to see all) sees the customer's balance and ledger in the Field Sales app.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { STALE_SETTINGS } from "@/lib/queryStaleTimes";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const NONE = "__none__";

type FieldSalesman = { id: string; employee_name: string };

export const fieldSalesmenQueryKey = (orgId: string | undefined) => ["employees", "field-sales", orgId] as const;

async function fetchFieldSalesmen(orgId: string): Promise<FieldSalesman[]> {
  const { data, error } = await supabase
    .from("employees")
    .select("id, employee_name")
    .eq("organization_id", orgId)
    .is("deleted_at", null)
    .eq("field_sales_access", true)
    .order("employee_name");
  if (error) throw error;
  return (data || []) as FieldSalesman[];
}

/** Only a changed value is saved (the column comes with SQL 168). */
export function customerSalesmanPatch(next: string, previous?: string | null): { salesman_employee_id?: string | null } {
  const a = next || "";
  const b = previous || "";
  if (a === b) return {};
  return { salesman_employee_id: a || null };
}

export function CustomerSalesmanSelect({
  orgId,
  value,
  onChange,
  id,
  className,
}: {
  orgId: string | undefined;
  value: string;
  onChange: (employeeId: string) => void;
  id?: string;
  className?: string;
}) {
  const query = useQuery({
    queryKey: fieldSalesmenQueryKey(orgId),
    queryFn: () => fetchFieldSalesmen(orgId!),
    enabled: !!orgId,
    staleTime: STALE_SETTINGS,
    refetchOnWindowFocus: false,
  });
  const list = query.data ?? [];
  return (
    <Select value={value || NONE} onValueChange={(next) => onChange(next === NONE ? "" : next)} disabled={query.isLoading}>
      <SelectTrigger id={id} className={className ?? "h-9"} data-testid="customer-salesman-select">
        <SelectValue placeholder={query.isLoading ? "Loading…" : "Select salesman"} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>No salesman</SelectItem>
        {list.map((s) => (
          <SelectItem key={s.id} value={s.id}>
            {s.employee_name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
