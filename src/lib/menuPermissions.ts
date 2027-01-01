const normalizePath = (path: string) => path.replace(/^\/+/, "").replace(/\/+$/, "");

/** Legacy submenu ids from older User Rights saves → canonical ids. */
export const LEGACY_MENU_ID_ALIASES: Record<string, string> = {
  delivery_challan: "delivery_challan_entry",
};

const MENU_PERMISSION_BY_PATH: Record<string, string> = {
  "": "main_dashboard",
  dashboard: "main_dashboard",
  "mobile-dashboard": "main_dashboard",
  products: "product_dashboard",
  "product-dashboard": "product_dashboard",
  "product-entry": "product_entry",
  // Product Master has its own right; until User Rights saves it, it follows Product Entry / Product Dashboard.
  "product-master": "product_master",
  // Calendar - Planner: on for everyone until User Rights unticks it.
  planner: "planner",
  // Leads (enquiries): on for everyone until User Rights unticks it.
  leads: "leads",
  "orphaned-products": "orphaned_products",
  customers: "customer_master",
  suppliers: "supplier_master",
  // Transporters are picked in Customer Master, so the same right opens Transport Master.
  transporters: "customer_master",
  employees: "employee_master",
  "pos-sales": "pos_sales",
  "pos-delivery-challan": "pos_sales",
  "pos-dashboard": "pos_dashboard",
  "sales-invoice": "sales_invoice",
  "sales-invoice-dashboard": "sales_invoice_dashboard",
  "quotation-entry": "quotation_entry",
  "quotation-dashboard": "quotation_dashboard",
  "sale-order-entry": "sale_order_entry",
  "sale-order-dashboard": "sale_order_dashboard",
  "pending-order-items": "pending_order_items",
  // Dispatch works on accepted sale orders.
  dispatch: "sale_order_dashboard",
  "sale-return-entry": "sale_return",
  "sale-returns": "sale_return_dashboard",
  "sale-return-dashboard": "sale_return_dashboard",
  "cn-sr-adjustment-register": "cn_sr_adjustment_register",
  "customer-reviews": "customer_reviews",
  "customer-notifications": "customer_notifications",
  "advance-booking-dashboard": "advance_booking_dashboard",
  "discount-scheme-dashboard": "discount_scheme_dashboard",
  "purchase-entry": "purchase_bill",
  "purchase-bills": "purchase_dashboard",
  "purchase-bill-dashboard": "purchase_dashboard",
  "purchase-order-entry": "purchase_order_entry",
  "purchase-orders": "purchase_order_dashboard",
  "purchase-returns": "purchase_return_dashboard",
  "purchase-return-entry": "purchase_return",
  "stock-report": "stock_report",
  "stock-summary": "stock_report",
  "product-catalogue": "product_catalogue",
  "owner-catalogue": "product_catalogue",
  "item-wise-sales": "item_wise_sales",
  "item-wise-stock": "item_wise_stock",
  "stock-ageing": "stock_ageing",
  "stock-analysis": "stock_analysis",
  "daily-cashier-report": "daily_cashier_report",
  "daily-tally": "daily_tally",
  "account-tally": "daily_tally",
  "daily-sale-analysis": "sale_analysis",
  "hourly-sales-analysis": "hourly_sales_analysis",
  "payments-dashboard": "payments_dashboard",
  "accounts-payments": "accounts_payments",
  // PDC cheques: clearing one records a customer payment.
  "pdc-cheques": "accounts_payments",
  accounts: "accounts_dashboard",
  "customer-party-balances": "customer_party_balances",
  "customer-ledger-report": "customer_ledger",
  "customer-account-statement": "customer_account_statement",
  "customer-account-statement-audit": "customer_account_statement",
  "customer-balance-activity": "customer_balance_activity",
  "customer-audit-report": "customer_audit_report",
  "payment-flow": "payment_flow",
  "expense-salary-report": "expense_salary_report",
  "supplier-party-balances": "supplier_party_balances",
  "customer-points-report": "customer_points_report",
  reports: "reports_hub",
  insights: "business_insights",
  "delivery-dashboard": "delivery_dashboard",
  "delivery-challan-entry": "delivery_challan_entry",
  "delivery-challan-dashboard": "delivery_challan_dashboard",
  "debit-notes": "sales_invoice_dashboard",
  "eway-bills": "sales_invoice_dashboard",
  settings: "settings_view",
  website: "website_settings",
  backup: "settings_view",
  "sale-settings": "settings_view",
  "barcode-printing": "barcode_printing",
  "stock-adjustment": "stock_adjustment",
  // Wastage is stock work an inventory user does (admin / manager only, see AppRoutes).
  "stock-wastage": "stock_report",
  // Reorder ends in a purchase order.
  reorder: "purchase_order_entry",
  // Expiry is a stock report; its write-off is wastage.
  "expiry-report": "stock_report",
  // Counter shifts: follows the Business (cashier) report right.
  "pos-shift-report": "daily_cashier_report",
  "stock-transfer": "stock_transfer",
  "stock-transfer-entry": "stock_transfer",
  "stock-settlement": "stock_settlement",
  "bulk-product-update": "bulk_product_update",
  // Price Change & Barcode changes product prices like Bulk Update.
  "price-change": "bulk_product_update",
  "tally-export": "tally_export",
  "recycle-bin": "recycle_bin",
  "user-rights": "user_rights",
  "audit-log": "audit_logs",
  "whatsapp-inbox": "whatsapp_inbox",
  "bulk-whatsapp": "bulk_whatsapp",
};

export const getMenuPermissionForPath = (path: string) => {
  const cleanPath = normalizePath(path);
  return MENU_PERMISSION_BY_PATH[cleanPath];
};

/** First landing page when main dashboard is disabled (order = priority). */
export const LANDING_ROUTE_ORDER = [
  "pos-sales",
  "pos-dashboard",
  "sales-invoice",
  "sales-invoice-dashboard",
  "purchase-entry",
  "purchase-bills",
  "product-dashboard",
  "stock-report",
  "daily-cashier-report",
  "customers",
  "settings",
] as const;

const DASHBOARD_MENU_IDS = new Set(["main_dashboard", "dashboard_view", "dashboard_customize"]);

export function normalizeStoredMenuPermissions(
  menu: Record<string, boolean> | undefined | null,
): Record<string, boolean> {
  const out = { ...(menu || {}) };
  for (const [legacy, canonical] of Object.entries(LEGACY_MENU_ID_ALIASES)) {
    if (out[legacy] === true && out[canonical] !== true) {
      out[canonical] = true;
    }
  }
  return out;
}

/** True when submenu is enabled and parent "Dashboard" main menu is enabled (if permissions exist). */
/** Menu items enabled by default when custom permissions exist but the key was never saved. */
const DEFAULT_ON_MENU_IDS = new Set([
  "business_insights",
  "customer_reviews",
  "planner",
  "leads",
]);

/**
 * Newer menu ids that follow older rights until the user saves their own choice in User Rights.
 * Only used while the id is unset: once User Rights saves true/false, that checkbox alone decides.
 * Fallback ids resolve through this map too (e.g. balance activity → account statement → ledger).
 */
export const MENU_FALLBACK_WHEN_UNSET: Record<string, string[]> = {
  customer_reviews: ["sales_invoice_dashboard"],
  // Pending Order Items (Dec 2026) follows the Sale Order Dashboard until User Rights saves its own tick.
  pending_order_items: ["sale_order_dashboard"],
  customer_notifications: ["sales_invoice_dashboard"],
  customer_party_balances: ["customer_ledger"],
  supplier_party_balances: ["accounts_dashboard", "purchase_dashboard"],
  customer_account_statement: ["customer_ledger"],
  customer_balance_activity: ["customer_account_statement", "customer_ledger"],
  customer_audit_report: ["customer_ledger"],
  customer_points_report: ["customer_ledger"],
  payment_flow: ["customer_party_balances", "customer_ledger", "supplier_party_balances", "accounts_dashboard"],
  cn_sr_adjustment_register: ["sale_return_dashboard", "sale_return"],
  expense_salary_report: ["accounting_reports_view"],
  stock_transfer: ["stock_adjustment"],
  // Older saved rights have no Product Master tick: anyone who could see or add products gets it.
  product_master: ["product_entry", "product_dashboard"],
  // Product Catalogue had no box of its own before Dec 2026: it followed Stock Report.
  product_catalogue: ["stock_report"],
};

function isGrantedInMenu(menu: Record<string, boolean>, id: string, depth = 0): boolean {
  if (menu[id] === true) return true;
  if (DEFAULT_ON_MENU_IDS.has(id) && menu[id] !== false) return true;
  const fallbacks = MENU_FALLBACK_WHEN_UNSET[id];
  if (!fallbacks || menu[id] !== undefined || depth > 4) return false;
  return fallbacks.some((f) => isGrantedInMenu(menu, f, depth + 1));
}

/** Fill unset newer ids from their legacy rights, so User Rights shows what the menu actually grants. */
export function applyMenuFallbacksWhenUnset(menu: Record<string, boolean>): Record<string, boolean> {
  const out = { ...menu };
  for (const id of Object.keys(MENU_FALLBACK_WHEN_UNSET)) {
    if (out[id] === undefined) out[id] = isGrantedInMenu(menu, id);
  }
  return out;
}

export function isMenuPermissionGranted(
  permissions: { menu?: Record<string, boolean>; mainMenu?: Record<string, boolean> } | null,
  menuId: string
): boolean {
  if (permissions === null) return true;

  const canonical = LEGACY_MENU_ID_ALIASES[menuId] ?? menuId;
  if (DASHBOARD_MENU_IDS.has(canonical) && permissions.mainMenu?.dashboard !== true) {
    return false;
  }

  const menu = normalizeStoredMenuPermissions(permissions.menu);
  if (canonical !== menuId && menu[menuId] === true) return true;
  return isGrantedInMenu(menu, canonical);
}

/** Default route after login or when main dashboard is blocked. */
export function resolveFirstAllowedPath(
  hasMenuAccess: (menuId: string) => boolean,
  permissions: { menu?: Record<string, boolean>; mainMenu?: Record<string, boolean> } | null,
  organizationRole?: string | null
): string {
  if (permissions === null && organizationRole === "admin") {
    return "";
  }
  if (permissions === null) {
    return "";
  }
  if (hasMenuAccess("main_dashboard")) {
    return "";
  }
  for (const path of LANDING_ROUTE_ORDER) {
    const perm = getMenuPermissionForPath(path);
    if (perm && hasMenuAccess(perm)) {
      return path;
    }
  }
  if (hasMenuAccess("settings_view")) {
    return "settings";
  }
  return "pos-sales";
}

/**
 * Mobile / native home path. When User Rights disables Main Dashboard,
 * do not land on OwnerDashboard KPI cards — use the first allowed route instead.
 */
export function resolveMobileLandingPath(
  hasMenuAccess: (menuId: string) => boolean,
  permissions: { menu?: Record<string, boolean>; mainMenu?: Record<string, boolean> } | null,
  organizationRole?: string | null
): string {
  if (permissions === null || hasMenuAccess("main_dashboard")) {
    return "mobile-dashboard";
  }
  return resolveFirstAllowedPath(hasMenuAccess, permissions, organizationRole);
}