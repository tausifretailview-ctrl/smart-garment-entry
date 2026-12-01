import { useState } from "react";
import { OwnerPurchaseDashboard } from "./OwnerPurchaseDashboard";
import { OwnerPurchaseBillList } from "./OwnerPurchaseBillList";
import { OwnerPurchaseBillDetail } from "./OwnerPurchaseBillDetail";
import { mobilePageScrollWithNavClass, MOBILE_PURCHASE_ENTRY_PATH } from "@/lib/mobileShell";
import { cn } from "@/lib/utils";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useScreenStep } from "@/hooks/useScreenStep";

type Screen = "dashboard" | "bills" | "detail";

const PurchaseScroll = ({ children }: { children: React.ReactNode }) => (
  <div className={cn(mobilePageScrollWithNavClass, "bg-muted/30")}>{children}</div>
);

export const OwnerPurchaseScreen = () => {
  const { orgNavigate } = useOrgNavigation();
  // Bill list (?view=bills) and bill (?bill=<id>) are history steps: the phone's Back goes one
  // screen back, the same as the arrow.
  const billsStep = useScreenStep("view");
  const billStep = useScreenStep("bill");
  const selectedBillId = billStep.value;
  const screen: Screen = selectedBillId ? "detail" : billsStep.value === "bills" ? "bills" : "dashboard";
  const [period, setPeriod] = useState<"today" | "week" | "month" | "custom">("today");
  const [customRange, setCustomRange] = useState<{ from: Date; to: Date } | null>(null);

  const handleViewBill = (billId: string) => billStep.open(billId);

  if (screen === "detail" && selectedBillId) {
    return (
      <PurchaseScroll>
        <OwnerPurchaseBillDetail
          billId={selectedBillId}
          onBack={billStep.close}
        />
      </PurchaseScroll>
    );
  }

  if (screen === "bills") {
    return (
      <PurchaseScroll>
        <OwnerPurchaseBillList
          period={period}
          customRange={customRange}
          onBack={billsStep.close}
          onViewBill={handleViewBill}
        />
      </PurchaseScroll>
    );
  }

  return (
    <PurchaseScroll>
      <OwnerPurchaseDashboard
      period={period}
      setPeriod={setPeriod}
      customRange={customRange}
      setCustomRange={setCustomRange}
      onViewAllBills={() => billsStep.open("bills")}
      onViewBill={handleViewBill}
      onNewBill={() => orgNavigate(MOBILE_PURCHASE_ENTRY_PATH)}
    />
    </PurchaseScroll>
  );
};
