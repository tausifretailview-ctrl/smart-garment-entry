import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { useOrganization } from "@/contexts/OrganizationContext";
import { fetchPurchaseSalesmen, setPurchaseSalesman, type PurchaseSalesman } from "@/lib/fieldSalesPurchaseSetting";

/**
 * Settings → Sale → Field Sales purchase entry: which salesmen may add purchase bills. Saved at
 * once (it is on the employee, not in the settings row), so no Save press is needed.
 */
export function FieldPurchaseSalesmen() {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const key = ["field-purchase-salesmen", orgId];
  const { data, error, isLoading } = useQuery({
    queryKey: key,
    enabled: !!orgId,
    queryFn: () => fetchPurchaseSalesmen(orgId!),
    staleTime: 30_000,
  });

  const change = async (s: PurchaseSalesman, allowed: boolean) => {
    if (!orgId) return;
    setBusy(s.id);
    try {
      await setPurchaseSalesman(orgId, s.id, allowed);
      queryClient.setQueryData<PurchaseSalesman[]>(key, (rows) =>
        Array.isArray(rows) ? rows.map((r) => (r.id === s.id ? { ...r, allowed } : r)) : rows,
      );
      toast.success(allowed ? `${s.name} can add purchase bills` : `${s.name} can no longer add purchase bills`);
    } catch (e) {
      toast.error(`Not saved. ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  const note = (text: string) => <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{text}</p>;
  if (isLoading) return <Loader2 className="mt-3 h-5 w-5 animate-spin text-slate-500" />;
  if (error) return note("The list of salesmen did not load. Open this page again.");
  if (data === "not_ready") return note("Run SQL 246 once. Then the salesmen show here to tick.");
  const rows = data ?? [];
  if (rows.length === 0) return note("No Field Sales salesman yet. Add one in Employee Master with Field Sales App Access.");

  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-white" data-testid="field-purchase-salesmen">
      <p className="border-b border-slate-100 px-3 py-2 text-sm font-semibold text-slate-800">
        Which salesmen may add purchase bills?
        <span className="block text-xs font-normal text-slate-600">
          {rows.some((r) => r.allowed)
            ? "They see the purchase rate of products. Saved as soon as you switch."
            : "Nobody is ticked yet, so no salesman can add a bill. They will see the purchase rate of products."}
        </span>
      </p>
      <ul className="divide-y divide-slate-100">
        {rows.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <label htmlFor={`field_purchase_${s.id}`} className="min-w-0 flex-1 cursor-pointer truncate text-sm font-medium text-slate-900">
              {s.name}
            </label>
            <Switch
              id={`field_purchase_${s.id}`}
              checked={s.allowed}
              disabled={busy === s.id}
              onCheckedChange={(on) => void change(s, on === true)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
