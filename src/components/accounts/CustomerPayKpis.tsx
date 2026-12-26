import { useCustomerAccountState } from "@/hooks/useCustomerAccountState";
import { PayKpi } from "@/components/accounts/paymentVoucherUi";
import {
  customerBalanceBreakdown,
  formatAccountInr,
  formatNetPositionLabel,
} from "@/utils/customerAccountStateView";

/** Bills due − pending credit notes − advance held = net balance (same figures as "Account at a glance"). */
export function CustomerPayKpis({ customerId, organizationId }: { customerId: string; organizationId: string }) {
  const { state, isLoading } = useCustomerAccountState(customerId, organizationId);
  if (isLoading) return <div className="text-xs text-muted-foreground">Loading account…</div>;
  const b = customerBalanceBreakdown(state);
  const advanceDetail = state.advanceLegs
    .map((leg) => `${leg.advanceNumber}: ${formatAccountInr(leg.remaining)} left of ${formatAccountInr(leg.amount)}`)
    .join("\n");
  return (
    <div className="flex flex-wrap gap-2" data-testid="customer-pay-kpis">
      <PayKpi
        label="Bills due"
        value={`${formatAccountInr(b.billsDue)}${b.billsDue < 0 ? " Cr" : ""}`}
        tone={b.billsDue > 0 ? "red" : undefined}
        title={
          state.openingBalance !== 0
            ? `Includes opening balance ${formatAccountInr(state.openingBalance)} ${state.openingBalance < 0 ? "Cr" : "Dr"}`
            : undefined
        }
      />
      {b.pendingCn > 0 && <PayKpi label="Credit notes" value={formatAccountInr(b.pendingCn)} tone="green" />}
      {b.unusedAdvance > 0 && (
        <PayKpi label="Advance held" value={formatAccountInr(b.unusedAdvance)} tone="green" title={advanceDetail || undefined} />
      )}
      <PayKpi label="Net balance" value={formatNetPositionLabel(state.netPosition)} />
    </div>
  );
}
