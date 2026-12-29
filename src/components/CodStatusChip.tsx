import { useQuery } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { codCollectedModeLabel, codPendingAmount } from "@/utils/cashOnDelivery";

/**
 * Small chip under a bill's status on the POS / Sales dashboards for Cash on Delivery bills:
 * "COD Pending" until the money is collected, then "COD · UPI" (the mode it was collected by).
 */
export function CodStatusChip({
  sale,
  collected,
  className,
}: {
  sale: { is_cod?: boolean | null; payment_method?: string | null; is_cancelled?: boolean | null };
  /** The row's own Paid state (the dashboard's settled figure). */
  collected: boolean;
  className?: string;
}) {
  if (!sale?.is_cod || sale.is_cancelled) return null;
  const mode = collected
    ? codCollectedModeLabel({ ...sale, payment_status: "completed" })
    : "";
  return (
    <span
      className={cn(
        "mt-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-px text-[10.5px] font-bold uppercase tracking-wide",
        collected
          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
          : "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200",
        className,
      )}
      title={collected ? "Cash on Delivery: money collected" : "Cash on Delivery: money still to collect"}
    >
      <Truck className="h-3 w-3" />
      {collected ? (mode ? `COD · ${mode}` : "COD Collected") : "COD Pending"}
    </span>
  );
}

export type CodPendingSummary = { count: number; amount: number };

/**
 * All of a shop's COD bills still to collect (any date). Empty when the shop has none or
 * SQL 234 (sales.is_cod) is not run yet.
 */
export function useCodPendingSummary(
  organizationId: string | null | undefined,
  saleType: "pos" | "invoice",
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["cod-pending-summary", organizationId, saleType],
    enabled: !!organizationId && enabled,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<CodPendingSummary> => {
      let q = supabase
        .from("sales")
        .select("net_amount, paid_amount, sale_return_adjust, payment_status, is_cod, is_cancelled")
        .eq("organization_id", organizationId!)
        .eq("is_cod", true)
        .is("deleted_at", null)
        .eq("is_cancelled", false)
        .neq("payment_status", "completed")
        .limit(1000);
      q = q.eq("sale_type", saleType);
      const { data, error } = await q;
      if (error) return { count: 0, amount: 0 };
      let amount = 0;
      let count = 0;
      for (const row of data || []) {
        const due = codPendingAmount(row as never);
        if (due > 0.5) {
          amount += due;
          count += 1;
        }
      }
      return { count, amount: Math.round(amount) };
    },
  });
}
