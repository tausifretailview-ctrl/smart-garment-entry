/**
 * Clean Dashboard: home is a board of big colour buttons, only the pages the shop chose, and
 * the top menu bar (blue menu + shortcut buttons) is taken off every page. Switched on in
 * Settings → Company → Home page (sale_settings.clean_dashboard, default off). Which buttons
 * show is saved per shop in settings.dashboard_settings.clean_dashboard ({ path: true/false }),
 * so the Settings page (which saves sale_settings whole) cannot overwrite the choice.
 */
import { Capacitor } from "@capacitor/core";
import { isForceDesktopViewEnabled } from "@/lib/desktopViewPreference";
import { getMenuPermissionForPath } from "@/lib/menuPermissions";

export const CLEAN_DASHBOARD_KEY = "clean_dashboard";
export const CLEAN_DASHBOARD_TILES_KEY = "clean_dashboard";
export const CLEAN_HOME_VIEW_KEY = "ezzy-clean-home-view-v1";

export type CleanGroup = "Sales" | "Purchase" | "Items & Stock" | "Parties & Money" | "Reports";

export const CLEAN_GROUPS: CleanGroup[] = ["Sales", "Purchase", "Items & Stock", "Parties & Money", "Reports"];

export type CleanTile = {
  /** Page path after the shop slug (also the tile id). */
  path: string;
  label: string;
  group: CleanGroup;
  /** lucide-react icon name (see CleanDashboard ICONS). */
  icon: string;
  /** Flat tile colour. */
  color: string;
  /** Shown until the shop chooses its own buttons. */
  byDefault?: boolean;
  /** User right that opens the page, when the path has none in menuPermissions (a list: any one opens it). */
  right?: string | string[];
  /** A window that opens over the home page (the old top-bar shortcuts) instead of a page. */
  dialog?: CleanDialog;
};

/** Top-bar shortcut windows a button can open (Header's Quick Stock / Size Stock / Quick Sale). */
export type CleanDialog = "quickStock" | "sizeStock" | "quickSale";

export const CLEAN_TILES: CleanTile[] = [
  { path: "sales-invoice", label: "Sale Bill", group: "Sales", icon: "FilePlus2", color: "#16a34a", byDefault: true },
  { path: "sale-return-entry", label: "Sale Return", group: "Sales", icon: "Undo2", color: "#dc2626", byDefault: true },
  { path: "sales-invoice-dashboard", label: "Sales Register", group: "Sales", icon: "Receipt", color: "#2563eb", byDefault: true },
  { path: "sale-order-entry", label: "Sale Order", group: "Sales", icon: "ClipboardPen", color: "#0d9488", byDefault: true },
  { path: "delivery-challan-dashboard", label: "Delivery Challan", group: "Sales", icon: "Truck", color: "#c026d3", byDefault: true },
  { path: "dialog:quick-sale", label: "Quick Sale", group: "Sales", icon: "FileText", color: "#0284c7", byDefault: true, dialog: "quickSale", right: ["sales_report_customer", "sales_invoice_dashboard", "pos_sales", "sales_invoice"] },
  { path: "sale-order-dashboard", label: "Sale Orders", group: "Sales", icon: "ClipboardList", color: "#ea580c" },
  { path: "pending-order-items", label: "Pending Order Items", group: "Sales", icon: "ClipboardCheck", color: "#b45309" },
  { path: "pos-sales", label: "POS Billing", group: "Sales", icon: "ScanBarcode", color: "#7c3aed" },
  { path: "pos-dashboard", label: "POS Bills", group: "Sales", icon: "Receipt", color: "#4f46e5" },
  { path: "quotation-dashboard", label: "Quotations", group: "Sales", icon: "FilePenLine", color: "#0891b2" },
  { path: "sale-returns", label: "Sale Return List", group: "Sales", icon: "Undo2", color: "#be123c" },
  { path: "eway-bills", label: "E-way Bills", group: "Sales", icon: "Route", color: "#475569" },

  { path: "purchase-entry", label: "Purchase Bill", group: "Purchase", icon: "PackagePlus", color: "#dc2626", byDefault: true },
  { path: "purchase-return-entry", label: "Purchase Return", group: "Purchase", icon: "PackageMinus", color: "#a855f7", byDefault: true },
  { path: "purchase-bills", label: "Purchase Register", group: "Purchase", icon: "ShoppingBag", color: "#9333ea", byDefault: true },
  { path: "purchase-orders", label: "Purchase Orders", group: "Purchase", icon: "ClipboardCheck", color: "#65a30d" },
  { path: "purchase-returns", label: "Purchase Return List", group: "Purchase", icon: "PackageMinus", color: "#e11d48" },

  { path: "products", label: "Items", group: "Items & Stock", icon: "Boxes", color: "#4f46e5", byDefault: true },
  { path: "stock-report", label: "Stock List", group: "Items & Stock", icon: "Warehouse", color: "#65a30d", byDefault: true },
  { path: "barcode-printing", label: "Barcodes", group: "Items & Stock", icon: "Barcode", color: "#334155", byDefault: true },
  { path: "dialog:quick-stock", label: "Quick Stock", group: "Items & Stock", icon: "Box", color: "#0891b2", byDefault: true, dialog: "quickStock", right: "stock_report" },
  { path: "dialog:size-stock", label: "Size wise Stock", group: "Items & Stock", icon: "LayoutGrid", color: "#ea580c", byDefault: true, dialog: "sizeStock", right: "stock_report" },
  { path: "product-entry", label: "Add Item", group: "Items & Stock", icon: "PackageOpen", color: "#c026d3" },
  { path: "product-master", label: "Product Master", group: "Items & Stock", icon: "ClipboardList", color: "#7c3aed" },
  { path: "stock-analysis", label: "Stock Analysis", group: "Items & Stock", icon: "ChartPie", color: "#0891b2" },

  { path: "accounts-payments", label: "Receipt / Payment", group: "Parties & Money", icon: "Wallet", color: "#0d9488", byDefault: true },
  { path: "customers", label: "Customers", group: "Parties & Money", icon: "Users", color: "#0891b2", byDefault: true },
  { path: "suppliers", label: "Suppliers", group: "Parties & Money", icon: "Factory", color: "#ea580c", byDefault: true },
  { path: "customer-party-balances", label: "Receivables", group: "Parties & Money", icon: "HandCoins", color: "#16a34a", byDefault: true },
  { path: "supplier-party-balances", label: "Payables", group: "Parties & Money", icon: "Banknote", color: "#dc2626", byDefault: true },
  { path: "payments-dashboard", label: "Payment Register", group: "Parties & Money", icon: "BookOpenText", color: "#2563eb" },
  { path: "customer-ledger-report", label: "Customer Ledger", group: "Parties & Money", icon: "BookOpenText", color: "#c026d3" },
  { path: "accounts", label: "Accounts", group: "Parties & Money", icon: "Landmark", color: "#4f46e5" },
  { path: "transporters", label: "Transporters", group: "Parties & Money", icon: "Container", color: "#475569" },

  { path: "daily-cashier-report", label: "Business Report", group: "Reports", icon: "CalendarRange", color: "#c026d3", byDefault: true },
  { path: "gst-reports", label: "GST Reports", group: "Reports", icon: "FileSpreadsheet", color: "#2563eb", byDefault: true, right: "gst_reports" },
  { path: "insights", label: "Statistics", group: "Reports", icon: "ChartColumnBig", color: "#dc2626", byDefault: true },
  { path: "item-wise-sales", label: "Item-wise Sales", group: "Reports", icon: "ChartColumnBig", color: "#ea580c" },
  { path: "account-tally", label: "Account Tally", group: "Reports", icon: "Calculator", color: "#0d9488" },
  { path: "reports", label: "All Reports", group: "Reports", icon: "ChartPie", color: "#0d9488" },
  { path: "settings", label: "Settings", group: "Reports", icon: "Settings", color: "#475569", byDefault: true },
];

export function isCleanDashboardEnabled(saleSettings: unknown): boolean {
  if (!saleSettings || typeof saleSettings !== "object") return false;
  return (saleSettings as Record<string, unknown>)[CLEAN_DASHBOARD_KEY] === true;
}

/**
 * Phones never get the Clean Dashboard, even with "Switch to Desktop View" on (which widens the
 * page to 1280px, so window width can't tell): the phone app keeps its own home and the menu bar.
 * Phone = the Android/iOS app, or a screen whose short side is under 768px.
 */
export function isPhoneForCleanDashboard(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    /* not in the app */
  }
  if (typeof screen === "undefined") return false;
  return Math.min(window.screen.width, window.screen.height) < 768;
}

export const CLEAN_PHONE_DESKTOP_KEY = "clean_dashboard_phone_desktop_view";

/** Settings → Company "Also on phone in Desktop View" (with Clean Dashboard on, off by default). */
export function isCleanOnPhoneDesktopView(saleSettings: unknown): boolean {
  if (!isCleanDashboardEnabled(saleSettings)) return false;
  return (saleSettings as Record<string, unknown>)[CLEAN_PHONE_DESKTOP_KEY] === true;
}

/**
 * Clean Dashboard as shown on this device: the shop setting, but not on a phone, unless the shop
 * turned on "Also on phone in Desktop View" and the phone is in "Switch to Desktop View".
 * The normal mobile home is never replaced.
 */
export function isCleanDashboardShown(saleSettings: unknown, forceDesktopView = isForceDesktopViewEnabled()): boolean {
  if (!isCleanDashboardEnabled(saleSettings)) return false;
  if (!isPhoneForCleanDashboard()) return true;
  return forceDesktopView && isCleanOnPhoneDesktopView(saleSettings);
}

export const CLEAN_HIDE_OVERVIEW_KEY = "clean_dashboard_hide_overview";

/** Settings → Company "Hide Overview tab" (with Clean Dashboard on): home shows only the buttons. */
export function isCleanOverviewHidden(saleSettings: unknown): boolean {
  if (!isCleanDashboardEnabled(saleSettings)) return false;
  return (saleSettings as Record<string, unknown>)[CLEAN_HIDE_OVERVIEW_KEY] === true;
}

/** Every button with its starting on/off state: the shape saved in dashboard_settings. */
export function defaultCleanTileChoice(tiles: CleanTile[] = CLEAN_TILES): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const t of tiles) out[t.path] = t.byDefault === true;
  return out;
}

/** Buttons this login may open (admins and logins without custom rights open all). */
export function allowedCleanTiles(
  hasMenuAccess: (menuId: string) => boolean,
  opensAll: boolean,
  tiles: CleanTile[] = CLEAN_TILES,
): CleanTile[] {
  if (opensAll) return tiles;
  return tiles.filter((t) => {
    const right = t.right ?? getMenuPermissionForPath(t.path);
    if (Array.isArray(right)) return right.some((r) => hasMenuAccess(r));
    return right ? hasMenuAccess(right) : false;
  });
}

/** The chosen buttons, in board order. A button missing from a saved choice keeps its default. */
export function chosenCleanTiles(tiles: CleanTile[], choice: Record<string, boolean> | null | undefined): CleanTile[] {
  return tiles.filter((t) => (choice && typeof choice[t.path] === "boolean" ? choice[t.path] : t.byDefault === true));
}
