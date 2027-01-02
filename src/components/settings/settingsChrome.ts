import type { LucideIcon } from "lucide-react";
import {
  Bell,
  Building2,
  CreditCard,
  MessageCircle,
  Package,
  Palette,
  Printer,
  Receipt,
  ClipboardList,
  FileText,
  Percent,
  RotateCcw,
  Truck,
  UserRound,
  ShoppingCart,
  Store,
  Users,
} from "lucide-react";

/** Visible Settings tabs. SMS is intentionally omitted — WhatsApp covers messaging. */
export type SettingsTabId =
  | "company"
  | "product"
  | "purchase"
  | "sale"
  | "pos"
  | "sale_order"
  | "quotation"
  | "sale_return"
  | "eway_einvoice"
  | "crm"
  | "discount_scheme"
  | "bill"
  | "payment"
  | "reports"
  | "users"
  | "whatsapp"
  | "branding";

export type SettingsTabItem = {
  id: SettingsTabId;
  label: string;
  icon: LucideIcon;
};

/**
 * Two pages share one settings form:
 * - Settings (/settings): shop-wide tabs.
 * - Sale Settings (/sale-settings, menu item after Backup): Sale, Sale Return, POS, Sale Order,
 *   Quotation, E-way & E-invoice, CRM, Discount Scheme (Tausif, 1 Jan 2027: Settings had too many options).
 */
export type SettingsPageVariant = "general" | "sale";

export const SETTINGS_TAB_ITEMS: SettingsTabItem[] = [
  { id: "company", label: "Company", icon: Building2 },
  { id: "product", label: "Product", icon: Package },
  { id: "purchase", label: "Purchase", icon: ShoppingCart },
  { id: "bill", label: "Bill & Barcode", icon: Printer },
  { id: "payment", label: "Payment", icon: CreditCard },
  { id: "reports", label: "Alerts", icon: Bell },
  { id: "users", label: "User Rights", icon: Users },
  { id: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  { id: "branding", label: "Branding", icon: Palette },
];

export const SALE_SETTINGS_TAB_ITEMS: SettingsTabItem[] = [
  { id: "sale", label: "Sale", icon: Receipt },
  { id: "sale_return", label: "Sale Return", icon: RotateCcw },
  { id: "pos", label: "POS", icon: Store },
  { id: "sale_order", label: "Sale Order", icon: ClipboardList },
  { id: "quotation", label: "Quotation", icon: FileText },
  { id: "eway_einvoice", label: "E-way & E-invoice", icon: Truck },
  { id: "crm", label: "CRM", icon: UserRound },
  { id: "discount_scheme", label: "Discount Scheme", icon: Percent },
];

export function settingsTabItems(variant: SettingsPageVariant): SettingsTabItem[] {
  return variant === "sale" ? SALE_SETTINGS_TAB_ITEMS : SETTINGS_TAB_ITEMS;
}

export const SETTINGS_TAB_IDS: SettingsTabId[] = SETTINGS_TAB_ITEMS.map((tab) => tab.id);
export const SALE_SETTINGS_TAB_IDS: SettingsTabId[] = SALE_SETTINGS_TAB_ITEMS.map((tab) => tab.id);

export const SETTINGS_TAB_SUBTITLE = SETTINGS_TAB_ITEMS.map((tab) => tab.label).join(" · ");
export const SALE_SETTINGS_TAB_SUBTITLE = SALE_SETTINGS_TAB_ITEMS.map((tab) => tab.label).join(" · ");

export const SALE_SETTINGS_PATH = "/sale-settings";

/** SMS is covered by WhatsApp. Backup is a main-menu page after Website. */
export const HIDDEN_SETTINGS_TABS = ["sms", "backup"] as const;

/** Input/control ids that belong on Settings → POS (not Sale). */
export const POS_TAB_SETTING_FIELD_IDS = [
  "default_pos_tax_type",
  "pos_numbering_format",
  "pos_series_start",
  "default_discount_in_rupees",
  "default_discount",
  "pos_allow_date_change",
  "allow_pos_edit_unit_price",
  "pos_unit_price_override_confirm_pct",
  "pos_quick_price_code",
  "pos_retain_salesman",
  "pos_per_line_salesman",
  "pos_barcode_price_mode",
  "pos_goods_ask_qty_dialog",
  "pos_dashboard_show_purchase_code",
  "pos_category_tier_pricing",
  "pos_scheme_auto_calculate_discount",
  "pos_bill_format",
  "pos_invoice_template",
] as const;

/** A tab on either settings page. */
export function isVisibleSettingsTab(id: string): id is SettingsTabId {
  return (SETTINGS_TAB_IDS as string[]).includes(id) || (SALE_SETTINGS_TAB_IDS as string[]).includes(id);
}

/** Which page holds this tab (Sale, POS, Sale Order, Quotation → Sale Settings). */
export function settingsPageForTab(id: string): SettingsPageVariant {
  return (SALE_SETTINGS_TAB_IDS as string[]).includes(id) ? "sale" : "general";
}

/** A tab of this page; anything else opens the page's first tab (Company / Sale). */
export function coerceSettingsTab(
  id: string | null | undefined,
  variant: SettingsPageVariant = "general",
): SettingsTabId {
  const ids = variant === "sale" ? SALE_SETTINGS_TAB_IDS : SETTINGS_TAB_IDS;
  if (id && (ids as string[]).includes(id)) return id as SettingsTabId;
  return ids[0];
}
