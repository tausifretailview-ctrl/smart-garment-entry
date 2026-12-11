import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { usePosPendingDayClose } from "@/hooks/usePosBusinessDay";
import { accountTallyPathForDay, formatBillDay } from "@/lib/data/posDayClose";

/**
 * Settings → POS "Close day": a past day of this shop was billed on but not closed in Account
 * Tally (the user forgot). Shown in POS the next day with a button to close it.
 */
export function PosPendingDayCloseBanner({ className }: { className?: string }) {
  const pending = usePosPendingDayClose();
  const { orgNavigate } = useOrgNavigation();
  const { hasMenuAccess, permissions, loading } = useUserPermissions();
  if (pending.length === 0) return null;
  const canOpen = !loading && (permissions === null || hasMenuAccess("daily_tally"));
  const days = pending.map(formatBillDay).join(", ");
  return (
    <div className={className}>
      <div
        className="flex flex-wrap items-center gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-sm font-semibold text-red-800"
        data-testid="pos-day-close-pending"
        role="status"
      >
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1">
          Account Tally pending: {days} not closed.
          {canOpen ? "" : " Ask the manager to close it in Account Tally."}
        </span>
        {canOpen && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 border-red-300 bg-white text-red-800 hover:bg-red-100"
            onClick={() => orgNavigate(accountTallyPathForDay(pending[0]))}
          >
            Close {formatBillDay(pending[0]).slice(0, 6)} now
          </Button>
        )}
      </div>
    </div>
  );
}
