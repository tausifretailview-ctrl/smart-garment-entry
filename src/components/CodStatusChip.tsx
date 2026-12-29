import { Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { codCollectedModeLabel } from "@/utils/cashOnDelivery";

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
