import { useQuery } from "@tanstack/react-query";
import { Lock, LockOpen } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { Checkbox } from "@/components/ui/checkbox";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { addDaysYmd, fetchClosedDaysFrom, formatBillDay } from "@/lib/data/posDayClose";
import { POS_BUSINESS_DAY_QUERY_HEAD } from "@/hooks/usePosBusinessDay";

/**
 * Settings → POS → Close day: is today closed, which day POS bills go to, and the emergency
 * "bill today anyway" (today only; it lapses at midnight by itself).
 */
export function PosCloseDayStatus({
  overrideToday,
  onOverrideToday,
}: {
  overrideToday: boolean;
  onOverrideToday: (on: boolean) => void;
}) {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const today = istCalendarYmd();
  const { data: closed } = useQuery({
    queryKey: [POS_BUSINESS_DAY_QUERY_HEAD, orgId, today],
    enabled: !!orgId,
    staleTime: 60_000,
    queryFn: () => fetchClosedDaysFrom(supabase as never, orgId!, today),
  });
  const todayClosed = closed?.has(today) === true;
  let next = addDaysYmd(today, 1);
  for (let i = 0; i < 7 && closed?.has(next); i++) next = addDaysYmd(next, 1);

  return (
    <div className="mt-2 space-y-2 rounded-md border border-slate-200 bg-white p-2.5 text-xs" data-testid="pos-close-day-status">
      {todayClosed ? (
        <p className="flex items-center gap-1.5 font-semibold text-amber-800">
          <Lock className="h-3.5 w-3.5" />
          Today ({formatBillDay(today)}) is closed.{" "}
          {overrideToday ? "Billing on today anyway (emergency)." : `POS bills are dated ${formatBillDay(next)}.`}
        </p>
      ) : (
        <p className="flex items-center gap-1.5 font-semibold text-emerald-700">
          <LockOpen className="h-3.5 w-3.5" />
          Today ({formatBillDay(today)}) is open. POS bills are dated today.
        </p>
      )}
      <label className="flex items-start gap-2 text-slate-700">
        <Checkbox
          checked={overrideToday}
          onCheckedChange={(v) => onOverrideToday(v === true)}
          aria-label="Emergency: bill today anyway"
          className="mt-0.5"
        />
        <span>
          <b>Emergency: bill today anyway</b> — POS bills stay on {formatBillDay(today)} even though it is closed.
          Only for today; from tomorrow the close day works again. Press Save Settings.
        </span>
      </label>
    </div>
  );
}
