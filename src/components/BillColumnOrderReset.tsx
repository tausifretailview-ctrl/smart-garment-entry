import { GripVertical, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Small note beside a bill's toolbar while column dragging is on: tells the user the headings
 * can be dragged, and puts the app's own order back once they moved something.
 */
export function BillColumnOrderReset({
  isCustom,
  onReset,
  className,
  testId = "bill-col-order-reset",
}: {
  isCustom: boolean;
  onReset: () => void;
  className?: string;
  testId?: string;
}) {
  if (!isCustom) {
    return (
      <span
        className={cn("hidden shrink-0 items-center gap-1 text-[11px] font-medium text-slate-500 xl:inline-flex", className)}
        title="Drag a column heading left or right to change the order. Item name stays first."
        data-testid={`${testId}-hint`}
      >
        <GripVertical className="h-3.5 w-3.5" />
        Drag headings to reorder
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onReset}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[12px] font-semibold text-slate-600 hover:bg-slate-50",
        className,
      )}
      title="Put the columns back in the default order"
      data-testid={testId}
    >
      <RotateCcw className="h-3.5 w-3.5" />
      Reset column order
    </button>
  );
}
