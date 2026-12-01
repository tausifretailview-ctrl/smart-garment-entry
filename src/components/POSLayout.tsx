import { ReactNode, Suspense, lazy, useState } from "react";
import { Menu, Home, Package, ShoppingCart, FileText, Settings, LogOut, Store, PlusCircle, Trash2, Keyboard, LayoutGrid, BarChart3, Package as PackageIcon, RotateCcw, Wallet, Banknote, Save, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useNavigate } from "react-router-dom";
import { resolveOrgLoginPath } from "@/lib/orgLoginRedirect";
import { usePOS, POSProvider } from "@/contexts/POSContext";
import { KeyboardShortcutsModal, useKeyboardShortcuts } from "@/components/KeyboardShortcutsModal";
import { useSharedAppShell } from "@/contexts/SharedAppShellContext";
import { OrgMoneyRealtimeInvalidation } from "@/hooks/useOrgMoneyRealtimeInvalidation";
import { LiveStockRefresh } from "@/hooks/useLiveStockRefresh";
// Non-critical floating widgets — code-split so POS first paint / bundle
// doesn't include chat, WhatsApp inbox, or the realtime notifier.
const LazyFloatingWhatsAppInbox = lazy(() =>
  import("@/components/FloatingWhatsAppInbox").then((m) => ({ default: m.FloatingWhatsAppInbox })),
);
const LazyWhatsAppMessageNotifier = lazy(() =>
  import("@/components/WhatsAppMessageNotifier").then((m) => ({ default: m.WhatsAppMessageNotifier })),
);
const LazyShopChatHost = lazy(() =>
  import("@/components/shop-chat/ShopChatHost").then((m) => ({ default: m.ShopChatHost })),
);
const LazyStorefrontEnquiryNotifier = lazy(() =>
  import("@/components/StorefrontEnquiryNotifier").then((m) => ({ default: m.StorefrontEnquiryNotifier })),
);
const LazyCustomerReviewNotifier = lazy(() =>
  import("@/components/CustomerReviewNotifier").then((m) => ({ default: m.CustomerReviewNotifier })),
);
const LazyPOSFloatingChat = lazy(() => import("@/components/POSFloatingChat"));
import { MobileBottomNav } from "@/components/mobile/MobileBottomNav";
import { OfflineIndicator } from "@/components/mobile/OfflineIndicator";
import { OfflinePosButton } from "@/components/pos/OfflinePosButton";
import { PosHeaderDateTime } from "@/components/pos/PosHeaderDateTime";
import { ShopChatButton } from "@/components/shop-chat/ShopChatButton";
import { SizeStockDialog } from "@/components/SizeStockDialog";
import {
  LazyFloatingPayments,
} from "@/components/lazyFloatingWidgets";
import { Truck } from "lucide-react";
import { PwaInstallBanner } from "@/components/mobile/PwaInstallBanner";
import { IdleMount } from "@/components/IdleMount";
import { mobileMainPaddingClass } from "@/lib/mobileShell";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { prefetchTabPage } from "@/lib/tabPageRegistry";
import { cn } from "@/lib/utils";
import { shopDisplayName } from "@/lib/shopShortName";

interface POSLayoutProps {
  children: ReactNode;
}

const POSLayoutContent = ({ children }: POSLayoutProps) => {
  const sharedShell = useSharedAppShell();
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { currentOrganization } = useOrganization();
  const { orgNavigate, orgSlug } = useOrgNavigation();
  const { onNewSale, onClearCart, onOpenCashierReport, onOpenStockReport, onOpenSaleReturn, onSaveChanges, onEstimatePrint, hasItems, isEditing, isSavingChanges, onOpenDeliveryChallan } = usePOS();
  const { isOpen, setIsOpen } = useKeyboardShortcuts("pos");
  const [showSizeStock, setShowSizeStock] = useState(false);
  const [showPayments, setShowPayments] = useState(false);
  const { hasMenuAccess, permissions, loading: permissionsLoading } = useUserPermissions();
  const can = (id: string) => !permissionsLoading && (permissions === null || hasMenuAccess(id));

  /**
   * Warm destination chunks as soon as the POS menu opens. Restricted users
   * (POS + Settings only) never get these after login; Settings used to cold-load
   * and flash blank / "Still loading…". Use intent so Save-Data/2g still warms.
   */
  const handleMenuOpenChange = (open: boolean) => {
    if (!open) return;
    if (can("main_dashboard")) prefetchTabPage("", { intent: true });
    if (can("pos_dashboard")) prefetchTabPage("pos-dashboard", { intent: true });
    if (can("product_dashboard")) prefetchTabPage("products", { intent: true });
    if (can("sales_invoice_dashboard")) {
      prefetchTabPage("sales-invoice-dashboard", { intent: true });
    }
    if (can("settings_view")) prefetchTabPage("settings", { intent: true });
    if (can("pos_sales")) prefetchTabPage("pos-delivery-challan", { intent: true });
  };

  const handleSignOut = async () => {
    await signOut();
    navigate(resolveOrgLoginPath());
  };

  const posDialogs = (
    <>
      <KeyboardShortcutsModal open={isOpen} onOpenChange={setIsOpen} context="pos" />
      <SizeStockDialog open={showSizeStock} onOpenChange={setShowSizeStock} />
      <LazyFloatingPayments open={showPayments} onOpenChange={setShowPayments} />
    </>
  );

  const posNavBtnClass =
    "text-primary-foreground hover:bg-primary/80 gap-1.5 h-9 px-2.5 text-sm sm:text-base font-semibold";
  const posNavIconClass = "h-5 w-5 shrink-0";

  const posHeader = (
      <header className="h-14 shrink-0 bg-primary text-primary-foreground flex items-center justify-between px-3 sm:px-4 shadow-md z-50 gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <DropdownMenu onOpenChange={handleMenuOpenChange}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="text-primary-foreground hover:bg-primary/80 h-9 w-9 shrink-0">
                <Menu className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48 bg-popover z-50">
              {can("main_dashboard") && <DropdownMenuItem onClick={() => orgNavigate("/")}> 
                <Home className="mr-2 h-4 w-4" />
                Dashboard
              </DropdownMenuItem>}
              {can("pos_dashboard") && <DropdownMenuItem onClick={() => orgNavigate("/pos-dashboard")}>
                <ShoppingCart className="mr-2 h-4 w-4" />
                POS Dashboard
              </DropdownMenuItem>}
              {can("product_dashboard") && <DropdownMenuItem onClick={() => orgNavigate("/products")}>
                <Package className="mr-2 h-4 w-4" />
                Products
              </DropdownMenuItem>}
              {can("sales_invoice_dashboard") && <DropdownMenuItem onClick={() => orgNavigate("/sales-invoice-dashboard")}>
                <FileText className="mr-2 h-4 w-4" />
                Sales Dashboard
              </DropdownMenuItem>}
              <DropdownMenuSeparator />
              {can("settings_view") && <DropdownMenuItem onClick={() => orgNavigate("/settings")}>
                <Settings className="mr-2 h-4 w-4" />
                Settings
              </DropdownMenuItem>}
              <DropdownMenuItem onClick={() => setIsOpen(true)}>
                <Keyboard className="mr-2 h-4 w-4" />
                Keyboard Shortcuts
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleSignOut}>
                <LogOut className="mr-2 h-4 w-4" />
                Sign Out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          
          <div className="flex items-center gap-2 min-w-0">
            <Store className="h-5 w-5 shrink-0" />
            <span className="font-semibold text-sm sm:text-base truncate max-w-[160px] md:max-w-[220px]">
              {shopDisplayName(currentOrganization, "POS")}
            </span>
          </div>
        </div>

        {/* Today's date and time, bold, before New Sale: cashiers were unsure of the date.
            It takes only the room left between the shop name and the buttons. */}
        <PosHeaderDateTime />

        <div className="flex items-center gap-0.5 sm:gap-1 flex-wrap justify-end min-w-0">
          <TooltipProvider>
            {onNewSale && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    onClick={onNewSale}
                    className={posNavBtnClass}
                  >
                    <PlusCircle className={posNavIconClass} />
                    <span className="hidden sm:inline">New Sale</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                  <p>Start a new sale <kbd className="ml-1 px-1 py-0.5 bg-muted rounded text-xs">F1</kbd></p>
                </TooltipContent>
              </Tooltip>
            )}
            {onClearCart && hasItems && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    onClick={onClearCart}
                    className={cn(posNavBtnClass, "hover:bg-destructive/80")}
                  >
                    <Trash2 className={posNavIconClass} />
                    <span className="hidden sm:inline">Clear</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                  <p>Clear cart <kbd className="ml-1 px-1 py-0.5 bg-muted rounded text-xs">Esc</kbd></p>
                </TooltipContent>
              </Tooltip>
            )}
            {onEstimatePrint && hasItems && !isEditing && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    onClick={onEstimatePrint}
                    className={posNavBtnClass}
                  >
                    <FileText className={posNavIconClass} />
                    <span className="hidden sm:inline">Estimate</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                  <p>Print Estimate without saving <kbd className="ml-1 px-1 py-0.5 bg-muted rounded text-xs">F9</kbd></p>
                </TooltipContent>
              </Tooltip>
            )}
            {isEditing && onSaveChanges && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    onClick={onSaveChanges}
                    disabled={isSavingChanges}
                    className={cn(posNavBtnClass, "hover:bg-green-600/80 bg-green-600/40")}
                  >
                    {isSavingChanges ? <Loader2 className={cn(posNavIconClass, "animate-spin")} /> : <Save className={posNavIconClass} />}
                    <span className="hidden sm:inline">{isSavingChanges ? 'Saving...' : 'Save Changes'}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                  <p>Save customer, salesman, notes, and credit-note adjustment</p>
                </TooltipContent>
              </Tooltip>
            )}
            {onOpenCashierReport && can("daily_cashier_report") && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    onClick={onOpenCashierReport}
                    className={posNavBtnClass}
                  >
                    <BarChart3 className={posNavIconClass} />
                    <span className="hidden sm:inline">Business</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                  <p>Business Report</p>
                </TooltipContent>
              </Tooltip>
            )}
            {onOpenStockReport && can("stock_report") && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    onClick={onOpenStockReport}
                    className={posNavBtnClass}
                  >
                    <PackageIcon className={posNavIconClass} />
                    <span className="hidden sm:inline">Stock</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                  <p>Quick Stock Check</p>
                </TooltipContent>
              </Tooltip>
            )}
            {onOpenSaleReturn && can("sale_return") && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    onClick={onOpenSaleReturn}
                    className={posNavBtnClass}
                  >
                    <RotateCcw className={posNavIconClass} />
                    <span className="hidden sm:inline">S/R</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                  <p>Sale Return</p>
                </TooltipContent>
              </Tooltip>
            )}
            {can("pos_sales") && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => orgNavigate("/pos-delivery-challan")}
                    onPointerEnter={() => prefetchTabPage("pos-delivery-challan", { intent: true })}
                    className={cn(posNavBtnClass, "hover:bg-orange-500/80 bg-orange-600/30")}
                  >
                    <Truck className={posNavIconClass} />
                    <span className="hidden sm:inline">DC</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                  <p>POS Delivery Challan — full page</p>
                </TooltipContent>
              </Tooltip>
            )}
            {can("stock_report") && <Tooltip>
              <TooltipTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => setShowSizeStock(true)}
                  className={posNavBtnClass}
                >
                  <LayoutGrid className={posNavIconClass} />
                  <span className="hidden sm:inline">Size Stock</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                <p>Size-wise Stock Report</p>
              </TooltipContent>
            </Tooltip>}
            {can("daily_tally") && <Tooltip>
              <TooltipTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => {
                    if (hasItems && !window.confirm("A bill is still open. Open Account Tally anyway?")) return;
                    orgNavigate("/account-tally");
                  }}
                  onPointerEnter={() => prefetchTabPage("account-tally", { intent: true })}
                  className={posNavBtnClass}
                >
                  <Wallet className={posNavIconClass} />
                  <span className="hidden sm:inline">Account Tally</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                <p>Day close: cash count, handover, closing balance</p>
              </TooltipContent>
            </Tooltip>}
            {(can("payment_recording") || can("payments_dashboard")) && <Tooltip>
              <TooltipTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => setShowPayments(true)}
                  className={posNavBtnClass}
                >
                  <Banknote className={posNavIconClass} />
                  <span className="hidden sm:inline">Payments</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                <p>Quick Payments (Receipt / Supplier / Expense)</p>
              </TooltipContent>
            </Tooltip>}
            <OfflinePosButton className={posNavBtnClass} />
            <ShopChatButton
              className="text-primary-foreground hover:bg-primary/80 h-10 w-10 rounded-md"
              iconClassName="h-6 w-6"
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="icon" 
                  onClick={() => setIsOpen(true)}
                  className="text-primary-foreground hover:bg-primary/80 h-9 w-9"
                >
                  <Keyboard className="h-5 w-5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-popover text-popover-foreground">
                <p>Keyboard shortcuts <kbd className="ml-1 px-1 py-0.5 bg-muted rounded text-xs">?</kbd></p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
          {/* Below 1536px the room goes to today's date and time (PosHeaderDateTime). */}
          <span className="hidden 2xl:inline text-base font-semibold opacity-95 ml-2 whitespace-nowrap">
            Point of Sale
          </span>
        </div>
      </header>
  );

  const posMain = (
      <main
        className={cn(
          "flex flex-1 flex-col min-h-0 overflow-hidden p-3 sm:p-4",
          mobileMainPaddingClass,
          "lg:p-0 lg:pb-0",
        )}
      >
        <div className="flex min-h-0 flex-1 flex-col h-full w-full overflow-hidden">
          {children}
        </div>
      </main>
  );

  if (sharedShell) {
    return (
      <div className="pos-layout-shell flex min-h-0 flex-1 flex-col w-full h-full max-h-full bg-background overflow-hidden">
        {posHeader}
        {posMain}
        {posDialogs}
      </div>
    );
  }

  return (
    <div className="pos-layout-shell flex flex-col h-[var(--ezzy-viewport-h,100dvh)] max-h-[var(--ezzy-viewport-h,100dvh)] w-full bg-background overflow-hidden">
      {posHeader}
      <OfflineIndicator />
      {posMain}
      <MobileBottomNav />
      {posDialogs}
      {/* All floating/background widgets deferred until browser is idle so
          POS scan/tender/save/print stay on the critical path. */}
      <IdleMount>
        <OrgMoneyRealtimeInvalidation />
        <LiveStockRefresh />
        <PwaInstallBanner />
        <Suspense fallback={null}>
          <LazyWhatsAppMessageNotifier />
          <LazyShopChatHost />
          <LazyStorefrontEnquiryNotifier />
          <LazyCustomerReviewNotifier />
        </Suspense>
        <div className="hidden lg:contents">
          <Suspense fallback={null}>
            <LazyFloatingWhatsAppInbox />
          </Suspense>
        </div>
        <Suspense fallback={null}>
          <LazyPOSFloatingChat />
        </Suspense>
      </IdleMount>
    </div>
  );
};

export const POSLayout = ({ children }: POSLayoutProps) => {
  // ChatProvider is bundled inside the lazy POSFloatingChat chunk, so the POS
  // shell no longer eagerly loads chat context on mount.
  return (
    <POSProvider>
      <POSLayoutContent>{children}</POSLayoutContent>
    </POSProvider>
  );
};
