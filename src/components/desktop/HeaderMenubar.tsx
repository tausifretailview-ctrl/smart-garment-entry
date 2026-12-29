import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
} from "@/components/ui/menubar";
import {
  BarChart3,
  BoxIcon,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  Package,
  Plus,
  Scale,
  ShoppingCart,
  TrendingUp,
  Truck,
  Percent,
  Ticket,
  Workflow,
  CalendarDays,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { prefetchCriticalEntryChunks, prefetchTabPage } from "@/lib/tabPageRegistry";
import { useSettings } from "@/hooks/useSettings";
import { useManufacturerERP } from "@/hooks/useManufacturerERP";
import { useGodownsEnabled, useIndustrialMode } from "@/hooks/useIndustrialMode";
import { useEwayBillOn } from "@/hooks/useEwayBillOn";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOptionalMenus } from "@/hooks/useOptionalMenus";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { isBulkWhatsAppEnabled } from "@/utils/whatsappFeatureSwitches";

export type HeaderMenubarProps = {
  can: (menuId: string) => boolean;
  canAccessReportsHub: boolean;
  canQuickSaleLookup: boolean;
  hasSpecialPermission: (id: string) => boolean;
  orgNavigate: (path: string, options?: { state?: Record<string, unknown> }) => void;
  openPosSales: () => void;
  onRefresh: () => void;
  /** Contact Support sheet (Generate Support Token). */
  onOpenSupport?: () => void;
  className?: string;
};

/** Same cache as NavLink / WindowTabsBar — hover speculative, pointerdown intent. */
function tabPrefetchProps(path: string) {
  return {
    onPointerEnter: () => prefetchTabPage(path),
    onPointerDown: () => prefetchTabPage(path, { intent: true }),
  };
}

export function HeaderMenubar({
  can,
  canAccessReportsHub,
  canQuickSaleLookup,
  hasSpecialPermission,
  orgNavigate,
  openPosSales,
  onRefresh,
  onOpenSupport,
  className,
}: HeaderMenubarProps) {
  const { data: orgSettings } = useSettings();
  const { organizationRole } = useOrganization();
  // Settings → Optional menus (new shops start with these hidden).
  const optionalMenus = useOptionalMenus();
  // Delivery Status is off until User Rights turns it on for this login (Dec 2026).
  const showDelivery = useUserPermissions().hasOptInMenu("delivery") && can("delivery_dashboard");
  const showManufacturing =
    useManufacturerERP().enabled && (organizationRole === "admin" || organizationRole === "manager");
  const industrialOn = useIndustrialMode().enabled;
  const godownsOn = useGodownsEnabled();
  const ewayBillOn = useEwayBillOn();
  const bulkWhatsAppOn = isBulkWhatsAppEnabled((orgSettings as { sale_settings?: unknown } | null)?.sale_settings);
  const showFile =
    can("pos_sales") ||
    can("sales_invoice") ||
    can("purchase_bill") ||
    can("quotation_entry") ||
    can("product_entry") ||
    can("product_master") ||
    can("settings_view") ||
    can("tally_export");

  const showView =
    can("main_dashboard") ||
    can("planner") ||
    can("pos_dashboard") ||
    can("sales_invoice_dashboard") ||
    can("purchase_dashboard") ||
    showDelivery ||
    can("payments_dashboard") ||
    can("accounts_dashboard") ||
    can("customer_ledger");

  const showSales =
    can("pos_sales") ||
    can("sales_invoice") ||
    can("sale_return_entry") ||
    can("sales_invoice_dashboard") ||
    can("quotation_entry") ||
    can("leads") ||
    can("discount_scheme_dashboard");

  const showPurchase =
    can("purchase_bill") ||
    can("purchase_dashboard") ||
    can("purchase_return") ||
    can("purchase_order_dashboard") ||
    can("stock_transfer");

  const showTools =
    can("barcode_printing") ||
    can("stock_adjustment") ||
    can("stock_settlement") ||
    can("bulk_product_update") ||
    can("tally_export") ||
    can("recycle_bin") ||
    can("user_rights") ||
    hasSpecialPermission("audit_logs") ||
    can("whatsapp_inbox") ||
    (bulkWhatsAppOn && can("bulk_whatsapp"));

  if (!showFile && !showView && !showSales && !showPurchase && !canAccessReportsHub && !showTools && !can("settings_view")) {
    return null;
  }

  return (
    <Menubar className={cn("erp-menubar h-auto border-0 bg-transparent p-0 shadow-none", className)}>
      {showFile && (
        <MenubarMenu>
          <MenubarTrigger
            className="erp-menubar-trigger"
            onPointerEnter={() => void prefetchCriticalEntryChunks()}
          >
            File
          </MenubarTrigger>
          <MenubarContent className="min-w-[12rem]">
            {can("pos_sales") && (
              <MenubarItem {...tabPrefetchProps("pos-sales")} onClick={openPosSales}>
                <ShoppingCart className="h-3.5 w-3.5 mr-2 opacity-60" />
                New POS Sale
                <MenubarShortcut>Alt+P</MenubarShortcut>
              </MenubarItem>
            )}
            {can("sales_invoice") && (
              <MenubarItem
                {...tabPrefetchProps("sales-invoice")}
                onClick={() => orgNavigate("/sales-invoice")}
              >
                <Plus className="h-3.5 w-3.5 mr-2 opacity-60" />
                New Invoice
                <MenubarShortcut>Alt+N</MenubarShortcut>
              </MenubarItem>
            )}
            {can("purchase_bill") && (
              <MenubarItem
                {...tabPrefetchProps("purchase-entry")}
                onClick={() => orgNavigate("/purchase-entry", { state: { newBill: true } })}
              >
                <Package className="h-3.5 w-3.5 mr-2 opacity-60" />
                New Purchase
                <MenubarShortcut>Alt+B</MenubarShortcut>
              </MenubarItem>
            )}
            {can("quotation_entry") && (
              <MenubarItem
                {...tabPrefetchProps("quotation-entry")}
                onClick={() => orgNavigate("/quotation-entry")}
              >
                <TrendingUp className="h-3.5 w-3.5 mr-2 opacity-60" />
                New Quotation
              </MenubarItem>
            )}
            {can("product_entry") && (
              <MenubarItem
                {...tabPrefetchProps("product-entry")}
                onClick={() => orgNavigate("/product-entry")}
              >
                <BoxIcon className="h-3.5 w-3.5 mr-2 opacity-60" />
                New Product
              </MenubarItem>
            )}
            {can("product_master") && (
              <MenubarItem
                {...tabPrefetchProps("product-master")}
                onClick={() => orgNavigate("/product-master")}
              >
                <BoxIcon className="h-3.5 w-3.5 mr-2 opacity-60" />
                Product Master
              </MenubarItem>
            )}
            {(can("sales_invoice") || can("purchase_bill")) && (
              <>
                <MenubarSeparator />
                <MenubarItem
                  onClick={() => toast("Print", { description: "Use Print on the current bill or Ctrl+P where available." })}
                >
                  Print…
                  <MenubarShortcut>Ctrl+P</MenubarShortcut>
                </MenubarItem>
              </>
            )}
            {can("tally_export") && (
              <MenubarItem
                {...tabPrefetchProps("tally-export")}
                onClick={() => orgNavigate("/tally-export")}
              >
                Export (Tally)…
              </MenubarItem>
            )}
            {can("settings_view") && (
              <>
                <MenubarSeparator />
                <MenubarItem {...tabPrefetchProps("settings")} onClick={() => orgNavigate("/settings")}>
                  Settings
                </MenubarItem>
              </>
            )}
          </MenubarContent>
        </MenubarMenu>
      )}

      <MenubarMenu>
        <MenubarTrigger className="erp-menubar-trigger">Edit</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={onRefresh}>
            Refresh App
            <MenubarShortcut>F5</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      {showView && (
        <MenubarMenu>
          <MenubarTrigger className="erp-menubar-trigger">View</MenubarTrigger>
          <MenubarContent className="min-w-[12rem]">
            {can("main_dashboard") && (
              <MenubarItem {...tabPrefetchProps("")} onClick={() => orgNavigate("/")}>
                <LayoutGrid className="h-3.5 w-3.5 mr-2 opacity-60" />
                Dashboard
                <MenubarShortcut>Alt+D</MenubarShortcut>
              </MenubarItem>
            )}
            {can("planner") && (
              <MenubarItem {...tabPrefetchProps("planner")} onClick={() => orgNavigate("/planner")}>
                <CalendarDays className="h-3.5 w-3.5 mr-2 opacity-60" />
                Calendar - Planner
              </MenubarItem>
            )}
            {can("pos_dashboard") && (
              <MenubarItem
                {...tabPrefetchProps("pos-dashboard")}
                onClick={() => orgNavigate("/pos-dashboard")}
              >
                <ShoppingCart className="h-3.5 w-3.5 mr-2 opacity-60" />
                POS Dashboard
              </MenubarItem>
            )}
            {can("sales_invoice_dashboard") && (
              <MenubarItem
                {...tabPrefetchProps("sales-invoice-dashboard")}
                onClick={() => orgNavigate("/sales-invoice-dashboard")}
              >
                <TrendingUp className="h-3.5 w-3.5 mr-2 opacity-60" />
                Invoice Dashboard
              </MenubarItem>
            )}
            {can("purchase_dashboard") && (
              <MenubarItem
                {...tabPrefetchProps("purchase-bills")}
                onClick={() => orgNavigate("/purchase-bills")}
              >
                <Package className="h-3.5 w-3.5 mr-2 opacity-60" />
                Purchase Dashboard
              </MenubarItem>
            )}
            {showDelivery && (
              <MenubarItem
                {...tabPrefetchProps("delivery-dashboard")}
                onClick={() => orgNavigate("/delivery-dashboard")}
              >
                Delivery Dashboard
              </MenubarItem>
            )}
            {can("payments_dashboard") && (
              <MenubarItem
                {...tabPrefetchProps("payments-dashboard")}
                onClick={() => orgNavigate("/payments-dashboard")}
              >
                Payments Dashboard
              </MenubarItem>
            )}
            {(can("accounts_payments") || can("payments_dashboard")) && (
              <MenubarItem
                {...tabPrefetchProps("pdc-cheques")}
                onClick={() => orgNavigate("/pdc-cheques")}
              >
                PDC Cheques
              </MenubarItem>
            )}
            {can("accounts_dashboard") && (
              <MenubarItem {...tabPrefetchProps("accounts")} onClick={() => orgNavigate("/accounts")}>
                Accounts & Ledger
              </MenubarItem>
            )}
            {can("customer_ledger") && (
              <MenubarItem
                {...tabPrefetchProps("customer-ledger-report")}
                onClick={() => orgNavigate("/customer-ledger-report")}
              >
                Customer Ledger
              </MenubarItem>
            )}
          </MenubarContent>
        </MenubarMenu>
      )}

      {showSales && (
        <MenubarMenu>
          <MenubarTrigger className="erp-menubar-trigger">Sales</MenubarTrigger>
          <MenubarContent>
            {can("sales_invoice") && (
              <MenubarItem
                {...tabPrefetchProps("sales-invoice")}
                onClick={() => orgNavigate("/sales-invoice")}
              >
                New Invoice
              </MenubarItem>
            )}
            {can("pos_sales") && (
              <MenubarItem {...tabPrefetchProps("pos-sales")} onClick={openPosSales}>
                POS / Counter
              </MenubarItem>
            )}
            {can("sale_return_entry") && (
              <MenubarItem
                {...tabPrefetchProps("sale-return-entry")}
                onClick={() => orgNavigate("/sale-return-entry")}
              >
                Sale Return
              </MenubarItem>
            )}
            {can("sales_invoice_dashboard") && (
              <MenubarItem
                {...tabPrefetchProps("sales-invoice-dashboard")}
                onClick={() => orgNavigate("/sales-invoice-dashboard")}
              >
                Sales Dashboard
              </MenubarItem>
            )}
            {optionalMenus.leads && can("leads") && (
              <MenubarItem {...tabPrefetchProps("leads")} onClick={() => orgNavigate("/leads")}>
                Leads
              </MenubarItem>
            )}
            {industrialOn && can("sales_invoice_dashboard") && (
              <MenubarItem onClick={() => orgNavigate("/debit-notes")}>Debit Notes</MenubarItem>
            )}
            {ewayBillOn && can("sales_invoice_dashboard") && (
              <MenubarItem onClick={() => orgNavigate("/eway-bills")}>E-Way Bills</MenubarItem>
            )}
            {can("discount_scheme_dashboard") && (
              <MenubarItem
                {...tabPrefetchProps("discount-scheme-dashboard")}
                onClick={() => orgNavigate("/discount-scheme-dashboard")}
              >
                <Percent className="h-3.5 w-3.5 mr-2 opacity-60" />
                Discount Scheme
              </MenubarItem>
            )}
            {(organizationRole === "admin" || organizationRole === "manager") && (
              <MenubarItem {...tabPrefetchProps("spin-and-win")} onClick={() => orgNavigate("/spin-and-win")}>
                <Ticket className="h-3.5 w-3.5 mr-2 opacity-60" />
                Spin &amp; Win
              </MenubarItem>
            )}
            {optionalMenus.masters && (organizationRole === "admin" || organizationRole === "manager") && (
              <MenubarItem onClick={() => orgNavigate("/salesman-locations")}>Salesman Location</MenubarItem>
            )}
            {canQuickSaleLookup && (
              <MenubarItem
                {...tabPrefetchProps("sales-report")}
                onClick={() => orgNavigate("/sales-report")}
              >
                Sales Report
              </MenubarItem>
            )}
          </MenubarContent>
        </MenubarMenu>
      )}

      {showPurchase && (
        <MenubarMenu>
          <MenubarTrigger
            className="erp-menubar-trigger"
            onPointerEnter={() => void prefetchTabPage("purchase-entry")}
          >
            Purchase
          </MenubarTrigger>
          <MenubarContent>
            {can("purchase_bill") && (
              <MenubarItem
                {...tabPrefetchProps("purchase-entry")}
                onClick={() => orgNavigate("/purchase-entry", { state: { newBill: true } })}
              >
                New Purchase Bill
              </MenubarItem>
            )}
            {can("purchase_dashboard") && (
              <MenubarItem
                {...tabPrefetchProps("purchase-bills")}
                onClick={() => orgNavigate("/purchase-bills")}
              >
                Purchase Dashboard
              </MenubarItem>
            )}
            {can("purchase_return") && (
              <MenubarItem
                {...tabPrefetchProps("purchase-returns")}
                onClick={() => orgNavigate("/purchase-returns")}
              >
                Purchase Returns
              </MenubarItem>
            )}
            {can("stock_transfer") && (
              <MenubarItem onClick={() => orgNavigate("/stock-transfer")}>
                Stock Transfer
              </MenubarItem>
            )}
            {optionalMenus.stock_alerts && (organizationRole === "admin" || organizationRole === "manager") && (
              <MenubarItem {...tabPrefetchProps("expiry-report")} onClick={() => orgNavigate("/expiry-report")}>
                Expiry
              </MenubarItem>
            )}
            {godownsOn && (organizationRole === "admin" || organizationRole === "manager") && (
              <MenubarItem onClick={() => orgNavigate("/godowns")}>Godowns</MenubarItem>
            )}
            {godownsOn && (organizationRole === "admin" || organizationRole === "manager") && (
              <MenubarItem onClick={() => orgNavigate("/godown-transfers")}>Godown Transfers</MenubarItem>
            )}
            {showManufacturing && (
              <MenubarItem onClick={() => orgNavigate("/manufacturing")}>
                Manufacturing
              </MenubarItem>
            )}
            {showManufacturing && (
              <MenubarItem onClick={() => orgNavigate("/fabric-to-workshop")}>Fabric to Workshop</MenubarItem>
            )}
            {showManufacturing && (
              <MenubarItem onClick={() => orgNavigate("/workshops")}>Workshop Master</MenubarItem>
            )}
          </MenubarContent>
        </MenubarMenu>
      )}

      {canAccessReportsHub && (
        <MenubarMenu>
          <MenubarTrigger className="erp-menubar-trigger">Reports</MenubarTrigger>
          <MenubarContent className="min-w-[12rem]">
            <MenubarItem {...tabPrefetchProps("reports")} onClick={() => orgNavigate("/reports")}>
              <BarChart3 className="h-3.5 w-3.5 mr-2 opacity-60" />
              Reports Hub
            </MenubarItem>
            {(organizationRole === "admin" || organizationRole === "manager") && (
              <MenubarItem {...tabPrefetchProps("pos-shift-report")} onClick={() => orgNavigate("/pos-shift-report")}>
                <BarChart3 className="h-3.5 w-3.5 mr-2 opacity-60" />
                Shift Report
              </MenubarItem>
            )}
            {can("accounting_reports_view") && (
              <MenubarItem
                {...tabPrefetchProps("accounting-reports")}
                onClick={() => orgNavigate("/accounting-reports")}
              >
                <FileSpreadsheet className="h-3.5 w-3.5 mr-2 opacity-60" />
                Accounting Reports
              </MenubarItem>
            )}
            {can("customer_ledger") && (
              <>
                <MenubarSeparator />
                <MenubarItem
                  {...tabPrefetchProps("customer-party-balances")}
                  onClick={() => orgNavigate("/customer-party-balances")}
                >
                  <Scale className="h-3.5 w-3.5 mr-2 opacity-60" />
                  Customer Balances
                </MenubarItem>
                <MenubarItem
                  {...tabPrefetchProps("customer-ledger-report")}
                  onClick={() => orgNavigate("/customer-ledger-report")}
                >
                  <FileText className="h-3.5 w-3.5 mr-2 opacity-60" />
                  Customer Ledger
                </MenubarItem>
              </>
            )}
            {(can("accounts_dashboard") || can("purchase_dashboard")) && (
              <MenubarItem
                {...tabPrefetchProps("supplier-party-balances")}
                onClick={() => orgNavigate("/supplier-party-balances")}
              >
                <Truck className="h-3.5 w-3.5 mr-2 opacity-60" />
                Supplier Balances
              </MenubarItem>
            )}
            {optionalMenus.customer_reports && (can("customer_ledger") || can("accounts_dashboard") || can("purchase_dashboard")) && (
              <MenubarItem onClick={() => orgNavigate("/payment-flow")}>
                <Workflow className="h-3.5 w-3.5 mr-2 opacity-60" />
                Payment Flow
              </MenubarItem>
            )}
            {can("stock_report") && (
              <MenubarItem
                {...tabPrefetchProps("stock-report")}
                onClick={() => orgNavigate("/stock-report")}
              >
                <Package className="h-3.5 w-3.5 mr-2 opacity-60" />
                Stock Report
                <MenubarShortcut>Alt+S</MenubarShortcut>
              </MenubarItem>
            )}
            {can("stock_report") && (
              <MenubarItem
                {...tabPrefetchProps("stock-summary")}
                onClick={() => orgNavigate("/stock-summary")}
              >
                <Package className="h-3.5 w-3.5 mr-2 opacity-60" />
                Stock Summary
              </MenubarItem>
            )}
            {can("product_catalogue") && (
              <MenubarItem
                {...tabPrefetchProps("product-catalogue")}
                onClick={() => orgNavigate("/product-catalogue")}
              >
                <Package className="h-3.5 w-3.5 mr-2 opacity-60" />
                Product Catalogue
              </MenubarItem>
            )}
            {can("sales_invoice_dashboard") && (
              <MenubarItem
                {...tabPrefetchProps("sales-invoice-dashboard")}
                onClick={() => orgNavigate("/sales-invoice-dashboard")}
              >
                Sales Dashboard
              </MenubarItem>
            )}
          </MenubarContent>
        </MenubarMenu>
      )}

      {showTools && (
        <MenubarMenu>
          <MenubarTrigger className="erp-menubar-trigger">Tools</MenubarTrigger>
          <MenubarContent className="min-w-[12rem]">
            {can("barcode_printing") && (
              <MenubarItem
                {...tabPrefetchProps("barcode-printing")}
                onClick={() => orgNavigate("/barcode-printing")}
              >
                Barcode Printing
              </MenubarItem>
            )}
            {optionalMenus.stock_tools && can("stock_adjustment") && (
              <MenubarItem
                {...tabPrefetchProps("stock-adjustment")}
                onClick={() => orgNavigate("/stock-adjustment")}
              >
                Stock Adjustment
              </MenubarItem>
            )}
            {optionalMenus.stock_tools && can("stock_settlement") && (
              <MenubarItem
                {...tabPrefetchProps("stock-settlement")}
                onClick={() => orgNavigate("/stock-settlement")}
              >
                Stock Settlement
              </MenubarItem>
            )}
            {optionalMenus.data_checks && organizationRole === "admin" && (
              <MenubarItem
                {...tabPrefetchProps("duplicate-purchase-bills")}
                onClick={() => orgNavigate("/duplicate-purchase-bills")}
              >
                Duplicate Purchase Bills
              </MenubarItem>
            )}
            {optionalMenus.data_checks && organizationRole === "admin" && (
              <MenubarItem
                {...tabPrefetchProps("customer-reconciliation")}
                onClick={() => orgNavigate("/customer-reconciliation")}
              >
                Customer Balance Reconciliation
              </MenubarItem>
            )}
            {can("bulk_product_update") && (
              <MenubarItem
                {...tabPrefetchProps("bulk-product-update")}
                onClick={() => orgNavigate("/bulk-product-update")}
              >
                Bulk Product Update
              </MenubarItem>
            )}
            {can("bulk_product_update") && (
              <MenubarItem
                {...tabPrefetchProps("price-change")}
                onClick={() => orgNavigate("/price-change")}
              >
                Price Change &amp; Barcode
              </MenubarItem>
            )}
            {can("tally_export") && (
              <MenubarItem
                {...tabPrefetchProps("tally-export")}
                onClick={() => orgNavigate("/tally-export")}
              >
                Tally Export
              </MenubarItem>
            )}
            {can("recycle_bin") && (
              <MenubarItem
                {...tabPrefetchProps("recycle-bin")}
                onClick={() => orgNavigate("/recycle-bin")}
              >
                Recycle Bin
              </MenubarItem>
            )}
            {can("user_rights") && (
              <MenubarItem
                {...tabPrefetchProps("user-rights")}
                onClick={() => orgNavigate("/user-rights")}
              >
                User Rights
              </MenubarItem>
            )}
            {hasSpecialPermission("audit_logs") && (
              <MenubarItem {...tabPrefetchProps("audit-log")} onClick={() => orgNavigate("/audit-log")}>
                Activity Log (Audit)
              </MenubarItem>
            )}
            {can("whatsapp_inbox") && (
              <MenubarItem
                {...tabPrefetchProps("whatsapp-inbox")}
                onClick={() => orgNavigate("/whatsapp-inbox", { state: { openUnread: true } })}
              >
                WhatsApp Inbox
              </MenubarItem>
            )}
            {bulkWhatsAppOn && can("bulk_whatsapp") && (
              <MenubarItem onClick={() => orgNavigate("/bulk-whatsapp")}>Bulk WhatsApp</MenubarItem>
            )}
          </MenubarContent>
        </MenubarMenu>
      )}

      {can("settings_view") && (
        <MenubarMenu>
          <MenubarTrigger className="erp-menubar-trigger">Help</MenubarTrigger>
          <MenubarContent>
            <MenubarItem {...tabPrefetchProps("settings")} onClick={() => orgNavigate("/settings")}>
              App Settings
            </MenubarItem>
            <MenubarSeparator />
            {onOpenSupport && (
              <MenubarItem onClick={onOpenSupport}>Generate Support Token</MenubarItem>
            )}
            <MenubarItem onClick={() => window.open("https://wa.me/917021432520", "_blank")}>
              WhatsApp Support
            </MenubarItem>
            <MenubarItem
              onClick={() => toast("About EzzyERP", { description: "EzzyERP v2.0 · Smart Inventory & Billing" })}
            >
              About EzzyERP
            </MenubarItem>
          </MenubarContent>
        </MenubarMenu>
      )}

    </Menubar>
  );
}
