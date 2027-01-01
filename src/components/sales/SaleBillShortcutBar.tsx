import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Banknote, Building2, Home, LayoutGrid, Package as PackageIcon, RotateCcw, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LazyFloatingPayments } from "@/components/lazyFloatingWidgets";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useOrganization } from "@/contexts/OrganizationContext";
import { resolveFirstAllowedPath } from "@/lib/menuPermissions";
import { prefetchTabPage } from "@/lib/tabPageRegistry";
import { shopDisplayName } from "@/lib/shopShortName";
import { cn } from "@/lib/utils";

// Popups load on first use only, so the Sale Bill itself stays light.
const SizeStockDialog = lazy(() =>
  import("@/components/SizeStockDialog").then((m) => ({ default: m.SizeStockDialog })),
);
const FloatingStockReport = lazy(() =>
  import("@/components/FloatingStockReport").then((m) => ({ default: m.FloatingStockReport })),
);

const btnClass =
  "h-8 text-white hover:text-white hover:bg-white/20 border border-white/30 text-xs gap-1.5 px-2 min-[1800px]:px-2.5 disabled:opacity-40";

/** One-click tools in the Sale Bill top bar, like the POS toolbar. Each shows only with its right. */
export function SaleBillShortcutBar({
  hasCustomer,
  onOpenLedger,
}: {
  hasCustomer: boolean;
  /** Opens the selected customer's account (bills, payments, returns). */
  onOpenLedger: () => void;
}) {
  const { orgNavigate } = useOrgNavigation();
  const { organizationRole, currentOrganization } = useOrganization();
  const { hasMenuAccess, permissions, loading } = useUserPermissions();
  const can = (id: string) => !loading && (permissions === null || hasMenuAccess(id));
  const canStock = can("stock_report");
  const canPayments = can("payment_recording") || can("payments_dashboard");
  const canSaleReturn = can("sale_return");

  const [sizeStockOpen, setSizeStockOpen] = useState(false);
  const [stockOpen, setStockOpen] = useState(false);
  const [paymentsOpen, setPaymentsOpen] = useState(false);
  const [sizeStockUsed, setSizeStockUsed] = useState(false);
  const [stockUsed, setStockUsed] = useState(false);
  if (sizeStockOpen && !sizeStockUsed) setSizeStockUsed(true);
  if (stockOpen && !stockUsed) setStockUsed(true);

  // Ctrl+G = Size Stock (same key as the main menu). Only for the Sale Bill on screen: hidden
  // window tabs stay mounted (display:none) and must not open their own copy.
  const rootRef = useRef<HTMLDivElement>(null);
  const canStockRef = useRef(canStock);
  canStockRef.current = canStock;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "g") return;
      if (!canStockRef.current) return;
      const el = rootRef.current;
      if (!el || el.getClientRects().length === 0) return;
      e.preventDefault();
      setSizeStockOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const goHome = () => {
    const first = resolveFirstAllowedPath(hasMenuAccess, permissions, organizationRole);
    orgNavigate(first ? `/${first}` : "/");
  };

  return (
    <div ref={rootRef} className="flex items-center gap-0.5" data-testid="sale-bill-shortcuts">
      {/* Which company this bill is for, right before Home: users with several companies
          switched and billed in the wrong one (Tausif, 1 Jan 2027). */}
      {currentOrganization?.name ? (
        <span
          className="mr-1 inline-flex h-8 max-w-[12rem] items-center gap-1.5 rounded-md border border-amber-300/70 bg-amber-400/15 px-2 text-[12px] font-extrabold uppercase tracking-wide text-amber-200 min-[1800px]:max-w-[9rem] min-[1920px]:max-w-[14rem]"
          title={`Company: ${shopDisplayName(currentOrganization)}`}
          data-testid="sale-shortcut-company"
        >
          <Building2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{shopDisplayName(currentOrganization)}</span>
        </span>
      ) : null}
      <Button variant="ghost" size="sm" onClick={goHome} onPointerEnter={() => prefetchTabPage("", { intent: true })}
        className={btnClass} title="Main dashboard (this bill stays open in its tab)" data-testid="sale-shortcut-home">
        <Home className="h-3.5 w-3.5" />
        <span className="hidden min-[1800px]:inline">Home</span>
      </Button>
      {canStock && (
        <Button variant="ghost" size="sm" onClick={() => setSizeStockOpen(true)} className={btnClass}
          title="Size-wise stock of a product (Ctrl+G)" data-testid="sale-shortcut-size-stock">
          <LayoutGrid className="h-3.5 w-3.5" />
          <span className="hidden min-[1800px]:inline">Size Stock</span>
          <kbd className="hidden 2xl:inline ml-0.5 px-1 py-px rounded bg-black/30 text-[10px] font-mono text-amber-200">Ctrl+G</kbd>
        </Button>
      )}
      {canStock && (
        <Button variant="ghost" size="sm" onClick={() => setStockOpen(true)} className={btnClass}
          title="Quick stock check by name or barcode" data-testid="sale-shortcut-stock">
          <PackageIcon className="h-3.5 w-3.5" />
          <span className="hidden min-[1800px]:inline">Stock</span>
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={onOpenLedger} disabled={!hasCustomer} className={btnClass}
        title={hasCustomer ? "Customer account: bills, payments, returns" : "Pick a customer first"}
        data-testid="sale-shortcut-ledger">
        <UserRound className="h-3.5 w-3.5" />
        <span className="hidden min-[1800px]:inline">Ledger</span>
      </Button>
      {canSaleReturn && (
        <Button variant="ghost" size="sm" onClick={() => orgNavigate("/sale-return-entry")}
          onPointerEnter={() => prefetchTabPage("sale-return-entry", { intent: true })}
          className={btnClass} title="Sale Return (opens in its own tab; this bill stays open)" data-testid="sale-shortcut-sr">
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden min-[1800px]:inline">S/R</span>
        </Button>
      )}
      {canPayments && (
        <Button variant="ghost" size="sm" onClick={() => setPaymentsOpen(true)} className={cn(btnClass)}
          title="Quick Payments (Receipt / Supplier / Expense)" data-testid="sale-shortcut-payments">
          <Banknote className="h-3.5 w-3.5" />
          <span className="hidden min-[1800px]:inline">Payments</span>
        </Button>
      )}

      {sizeStockUsed && (
        <Suspense fallback={null}>
          <SizeStockDialog open={sizeStockOpen} onOpenChange={setSizeStockOpen} />
        </Suspense>
      )}
      {stockUsed && (
        <Suspense fallback={null}>
          <FloatingStockReport open={stockOpen} onOpenChange={setStockOpen} />
        </Suspense>
      )}
      <LazyFloatingPayments open={paymentsOpen} onOpenChange={setPaymentsOpen} />
    </div>
  );
}
