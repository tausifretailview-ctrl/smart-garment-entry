import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { isAccountingEngineOnForOrg } from "@/utils/accounting/journalService";
import {
  applySupplierAdvanceToBills,
  fetchSupplierAdvances,
  planAdvanceAllocation,
} from "@/utils/supplierAdvance";
import { invalidateSupplierPaymentViewsAfterMutation } from "@/utils/supplierPaymentViews";

type Props = {
  organizationId: string;
  supplierId?: string | null;
  supplierName?: string | null;
  billId: string;
  billRef: string;
  /** Pending on the bill right now. */
  pending: number;
  /** Called after the advance was adjusted, with the amount moved onto the bill. */
  onAdjusted?: (amount: number) => void;
};

/**
 * Purchase dashboard → Record Payment: shows the supplier's advance (money paid before the
 * bill) and adjusts it against this bill in one click (see utils/supplierAdvance.ts).
 */
export function SupplierAdvanceAdjustBox({
  organizationId,
  supplierId,
  supplierName,
  billId,
  billRef,
  pending,
  onAdjusted,
}: Props) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);

  const { data: summary } = useQuery({
    queryKey: ["supplier-advances", organizationId, supplierId],
    queryFn: () => fetchSupplierAdvances(supabase, organizationId, String(supplierId)),
    enabled: !!organizationId && !!supplierId,
    staleTime: 30 * 1000,
  });

  const available = summary?.totalAvailable ?? 0;
  if (!supplierId || available <= 0.009 || pending <= 0.009) return null;
  const willAdjust = Math.min(available, pending);

  const handleAdjust = async () => {
    if (busy || !summary) return;
    setBusy(true);
    try {
      const pieces = planAdvanceAllocation(summary.entries, [{ billId, billRef, pending }]);
      const postLedger = await isAccountingEngineOnForOrg(organizationId, supabase);
      const res = await applySupplierAdvanceToBills(supabase, {
        organizationId,
        supplierId,
        supplierName: supplierName || undefined,
        pieces,
        billRefById: new Map([[billId, billRef]]),
        postLedger,
        userId: user?.id ?? null,
      });
      toast.success(`Advance ₹${res.adjusted.toFixed(2)} adjusted against bill ${billRef}`);
      onAdjusted?.(res.adjusted);
    } catch (e: any) {
      toast.error(`Could not adjust advance: ${e?.message || e}`);
    } finally {
      invalidateSupplierPaymentViewsAfterMutation(queryClient, organizationId);
      setBusy(false);
    }
  };

  return (
    <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm dark:border-emerald-800 dark:bg-emerald-950/30">
      <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
        <Wallet className="h-4 w-4" />
        Supplier advance available: ₹{available.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {summary?.entries.length === 1
          ? `Advance ${summary.entries[0].voucherNumber}`
          : `${summary?.entries.length ?? 0} advance payments`}{" "}
        not yet adjusted to any bill. No new money is paid; the advance is moved onto this bill.
      </p>
      <Button
        type="button"
        size="sm"
        className="mt-2 bg-emerald-600 hover:bg-emerald-700"
        onClick={handleAdjust}
        disabled={busy}
      >
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Adjust ₹{willAdjust.toLocaleString("en-IN", { minimumFractionDigits: 2 })} from advance
      </Button>
    </div>
  );
}
