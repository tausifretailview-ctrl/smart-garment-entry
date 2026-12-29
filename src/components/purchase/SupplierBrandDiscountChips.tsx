import { Tag } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SupplierBrandDiscount } from "@/hooks/useSupplierBrandDiscounts";

interface Props {
  discounts: SupplierBrandDiscount[];
  className?: string;
}

/**
 * Purchase Bill: the picked supplier's brand-wise discounts (Supplier Master → Brand-wise
 * Discount, SQL 235). Items of these brands get this DISC % when added. Hidden when none.
 */
export function SupplierBrandDiscountChips({ discounts, className }: Props) {
  if (!discounts.length) return null;
  return (
    <div
      className={cn("flex flex-wrap items-center gap-1.5 pt-1.5 text-xs", className)}
      data-testid="supplier-brand-discounts"
    >
      <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
        <Tag className="h-3.5 w-3.5 text-emerald-600" />
        Brand discount:
      </span>
      {discounts.map((d) => (
        <span
          key={d.brand}
          className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800"
        >
          {d.brand}
          <span className="font-bold tabular-nums">{Number(d.discount_percent)}%</span>
        </span>
      ))}
    </div>
  );
}
