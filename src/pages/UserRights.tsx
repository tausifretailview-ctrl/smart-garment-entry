import React, { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { membersWhoseRightsCanBeSet } from "@/lib/userRightsScope";
import { useGroupShops } from "@/hooks/useGroupShops";
import { copyRightsToShops } from "@/lib/data/copyUserRights";
import * as SwitchPrimitives from "@radix-ui/react-switch";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2, Shield, Users, Save, LayoutDashboard, Package, ShoppingCart, FileText, Truck, Wallet, UserCog, Calculator, Settings, Trash2, Columns } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { BackToDashboard } from "@/components/BackToDashboard";
import { cn } from "@/lib/utils";
import { applyMenuFallbacksWhenUnset, normalizeStoredMenuPermissions } from "@/lib/menuPermissions";
import {
  OPT_IN_MAIN_MENUS,
  OPT_IN_MENU_LABELS,
  isOptInMainMenu,
  optInMenusForUser,
  withOptInMenu,
  type OptInMainMenu,
} from "@/lib/optInMenus";
import type { Json } from "@/integrations/supabase/types";
import { CANCEL_INVOICE_DASHBOARD_RIGHT } from "@/lib/cancelInvoiceRight";

// Define menu structure with main menus and submenus
const menuStructure = [
  {
    id: "dashboard",
    name: "Dashboard",
    icon: LayoutDashboard,
    submenus: [
      { id: "main_dashboard", name: "Main Dashboard" },
      { id: "dashboard_view", name: "View Dashboard" },
      { id: "dashboard_customize", name: "Customize Dashboard" },
      { id: "planner", name: "Calendar - Planner" },
    ],
  },
  {
    id: "master",
    name: "Master",
    icon: UserCog,
    submenus: [
      { id: "customer_master", name: "Customer Master" },
      { id: "product_master", name: "Product Master" },
      { id: "supplier_master", name: "Supplier Master" },
      { id: "employee_master", name: "Employee Master" },
    ],
  },
  {
    id: "inventory",
    name: "Inventory",
    icon: Package,
    submenus: [
      { id: "product_dashboard", name: "Product Dashboard" },
      { id: "product_entry", name: "Product Entry" },
      { id: "orphaned_products", name: "Orphaned Products" },
      { id: "purchase_order_entry", name: "Purchase Orders" },
      { id: "purchase_order_dashboard", name: "Purchase Order Dashboard" },
      { id: "purchase_bill", name: "Purchase Bill" },
      { id: "purchase_dashboard", name: "Purchase Dashboard" },
      { id: "purchase_return", name: "Purchase Return" },
      { id: "purchase_return_dashboard", name: "Purchase Returns Dashboard" },
      { id: "stock_report", name: "Stock Report" },
      { id: "product_catalogue", name: "Product Catalogue (PDF on WhatsApp, also in the mobile app)" },
      { id: "barcode_printing", name: "Barcode Printing" },
    ],
  },
  {
    id: "sales",
    name: "Sales",
    icon: ShoppingCart,
    submenus: [
      { id: "pos_sales", name: "POS Sales" },
      { id: "pos_dashboard", name: "POS Dashboard" },
      { id: "sales_invoice", name: "Sales Invoice" },
      { id: "sales_invoice_dashboard", name: "Sales Invoice Dashboard" },
      { id: "leads", name: "Leads (enquiries)" },
      { id: "quotation_entry", name: "Quotation Entry" },
      { id: "quotation_dashboard", name: "Quotation Dashboard" },
      { id: "sale_order_entry", name: "Sale Order Entry" },
      { id: "sale_order_dashboard", name: "Sale Order Dashboard" },
      { id: "pending_order_items", name: "Pending Order Items" },
      { id: "sale_return", name: "Sale Return" },
      { id: "sale_return_dashboard", name: "Sale Return Dashboard" },
      { id: "delivery_challan_entry", name: "Delivery Challan Entry" },
      { id: "delivery_challan_dashboard", name: "Delivery Challan Dashboard" },
      { id: "advance_booking_dashboard", name: "Advance Booking Dashboard" },
      { id: "discount_scheme_dashboard", name: "Discount Scheme" },
    ],
  },
  {
    id: "reports",
    name: "Reports",
    icon: FileText,
    submenus: [
      { id: "reports_hub", name: "Reports Hub" },
      { id: "business_insights", name: "Business Insights" },
      { id: "stock_report", name: "Stock Report" },
      { id: "stock_analysis", name: "Stock Analysis" },
      { id: "stock_ageing", name: "Stock Ageing" },
      { id: "daily_cashier_report", name: "Business Report" },
      { id: "daily_tally", name: "Daily Tally" },
      { id: "sale_analysis", name: "Sale Analysis" },
      { id: "einvoice_report", name: "E-Invoice Report" },
      { id: "sales_report_customer", name: "Sales Report by Customer" },
      { id: "purchase_report_supplier", name: "Purchase Report by Supplier" },
      { id: "item_wise_sales", name: "Item Wise Sales Report" },
      { id: "item_wise_stock", name: "Item Wise Stock Report" },
      { id: "gst_register", name: "GST Sale/Purchase Register" },
      { id: "product_tracking", name: "Product Tracking Report" },
      { id: "price_history", name: "Price History Report" },
      { id: "gst_reports", name: "GST Reports" },
      { id: "sales_analytics", name: "Sales Analytics Dashboard" },
      { id: "tally_export", name: "Tally Export" },
      { id: "accounting_reports_view", name: "Accounting Reports" },
      { id: "expense_salary_report", name: "Expense & Salary Report" },
      { id: "net_profit_analysis", name: "Net Profit Analysis" },
      { id: "hourly_sales_analysis", name: "Hourly Sales Analysis" },
      { id: "customer_ledger", name: "Customer Ledger" },
      { id: "customer_party_balances", name: "Customer Balances" },
      { id: "supplier_party_balances", name: "Supplier Balances" },
      { id: "payment_flow", name: "Payment Flow" },
      { id: "customer_account_statement", name: "Customer Account Statement" },
      { id: "customer_balance_activity", name: "Customer balance & activity" },
      { id: "cn_sr_adjustment_register", name: "CN / S-R Adjustment Register" },
      { id: "customer_audit_report", name: "Customer Audit Report" },
      { id: "customer_points_report", name: "Customer Points Report" },
      { id: "customer_reviews", name: "Customer Reviews" },
      { id: "customer_notifications", name: "Customer Notifications" },
    ],
  },
  {
    // Own main menu item (Dec 2026); off until ticked here for the login, owner included.
    id: "dispatch",
    name: "Dispatch",
    icon: Truck,
    submenus: [] as { id: string; name: string }[],
  },
  {
    id: "delivery",
    name: "Delivery Status",
    icon: Truck,
    submenus: [
      { id: "delivery_dashboard", name: "Delivery Dashboard" },
      { id: "delivery_update", name: "Update Delivery Status" },
      { id: "delivery_whatsapp", name: "WhatsApp Notifications" },
    ],
  },
  {
    id: "accounts",
    name: "Accounts",
    icon: Wallet,
    submenus: [
      { id: "accounts_dashboard", name: "Accounts Dashboard" },
      { id: "payments_dashboard", name: "Payments Dashboard" },
      { id: "accounts_payments", name: "Record Payments (Full Page)" },
      { id: "payment_recording", name: "Record Payments" },
    ],
  },
  {
    id: "settings",
    name: "Settings",
    icon: Settings,
    submenus: [
      { id: "profile_view", name: "Profile" },
      { id: "settings_view", name: "Settings" },
      { id: "website_settings", name: "Website / Store" },
      { id: "organization_management", name: "Organization" },
      { id: "barcode_printing_settings", name: "Barcode Printing" },
      { id: "whatsapp_logs", name: "WhatsApp Logs" },
      { id: "whatsapp_inbox", name: "WhatsApp Inbox" },
      { id: "bulk_whatsapp", name: "Bulk WhatsApp" },
      { id: "recycle_bin", name: "Recycle Bin" },
      { id: "user_rights", name: "User Rights" },
      { id: "stock_adjustment", name: "Stock Adjustment" },
      { id: "stock_transfer", name: "Stock Transfer" },
      { id: "stock_settlement", name: "Stock Settlement" },
      { id: "bulk_product_update", name: "Bulk Product Update" },
    ],
  },
];

// Special rights that can be enabled/disabled
const specialRights = [
  { id: "modify_records", name: "Modify Records", description: "Allow editing existing records" },
  { id: "delete_records", name: "Delete Records", description: "Allow deleting records" },
  { id: CANCEL_INVOICE_DASHBOARD_RIGHT, name: "Cancel Invoice", description: "Show Cancel Invoice / Cancel Selected on the Sale, Purchase and POS dashboards (reverses stock; hidden by default, owners too)" },
  { id: "cancel_invoice", name: "Save duplicate Purchase Bill", description: "Save a Purchase Bill anyway when one with the same supplier, date and amount was saved before (Cancel Invoice also needs this; it is switched on with it)" },
  { id: "edit_paid_invoices", name: "Edit Paid Invoices", description: "Allow editing and deleting fully paid invoices" },
  { id: "pos_edit_unit_price", name: "Edit POS unit price", description: "Allow editing Unit Price on the POS cart (also requires Sale setting Allow POS edit unit price)" },
  { id: "whatsapp_send", name: "WhatsApp Messaging", description: "Send messages via WhatsApp" },
  { id: "detail_accounting", name: "Detail Accounting", description: "Access detailed accounting features" },
  { id: "export_data", name: "Export Data", description: "Export data to Excel/PDF" },
  { id: "audit_logs", name: "View Audit Logs", description: "Access audit log history" },
  { id: "view_gross_profit", name: "View Gross Profit", description: "View profit margins and cost data on dashboard" },
  { id: "ai_chatbot", name: "AI Chatbot", description: "Access AI assistant for queries" },
  { id: "salesman_edit_order", name: "Field Sales: edit own pending orders", description: "The salesman can add or remove products on an order he took until the shop accepts or bills it (on by default; needs SQL 110)" },
  { id: "fee_structure_edit", name: "Edit Fee Structure", description: "Allow editing fee amounts and saving fee structure" },
  { id: "reset_data", name: "Reset Organization Data", description: "Allow resetting all organization data" },
  { id: "system_health", name: "System Health", description: "Access System Health diagnostics page (hidden by default)" },
  { id: "sale_bill_purchase_cost", name: "Sale Bill: Purchase Cost", description: "See purchase rate and landing cost (with and without GST) from the ▲ on each Sale Bill line (hidden by default; owners always see it)" },
  { id: "pos_margin_indicator", name: "POS Margin Indicator", description: "See live markup % (profit on purchase value) and total profit on the POS billing screen (hidden by default)" },
  { id: "dc_only", name: "DC User (only DC)", description: "This login sees only DC (No GST) purchases, DC stock, DC sales and DC reports; GST bills are hidden and Purchase Entry opens with DC ticked. Use with the Manager role (needs the 25 Oct 2026 DC User SQL; off by default)" },
];

// Column visibility config for modules
const columnConfig = [
  {
    id: "sales_invoice",
    name: "Sales Invoice Columns",
    columns: [
      { id: "hsn", name: "HSN" },
      { id: "box", name: "Box" },
      { id: "color", name: "Color" },
      { id: "mrp", name: "MRP" },
      { id: "disc_percent", name: "Disc%" },
      { id: "disc_amount", name: "Disc ₹" },
      { id: "gst", name: "GST%" },
    ],
  },
  {
    id: "purchase_bill",
    name: "Purchase Bill Columns",
    columns: [
      { id: "size", name: "Size" },
      { id: "hsn", name: "HSN" },
      { id: "gst", name: "GST%" },
      { id: "disc_percent", name: "Disc%" },
      { id: "mrp", name: "MRP" },
      { id: "margin", name: "Margin ₹ / %" },
    ],
  },
  {
    id: "product_entry",
    name: "Add New Product Form (Purchase)",
    columns: [
      { id: "pur_gst", name: "Purchase GST %" },
      { id: "sale_gst", name: "Sale GST %" },
      { id: "markup", name: "Markup %" },
    ],
  },
];

// Default basic permissions for new users
const defaultBasicPermissions: Record<string, boolean> = {
  main_dashboard: true,
  dashboard_view: true,
  customer_master: true,
  product_master: true,
  product_dashboard: true,
  pos_sales: true,
  pos_dashboard: true,
  reports_hub: true,
  business_insights: true,
  discount_scheme_dashboard: false,
};

// Default permissions for managers - more comprehensive access
const defaultManagerPermissions: Record<string, boolean> = {
  main_dashboard: true,
  dashboard_view: true,
  dashboard_customize: true,
  customer_master: true,
  supplier_master: true,
  employee_master: true,
  product_master: true,
  product_dashboard: true,
  product_entry: true,
  purchase_order_entry: false,
  purchase_order_dashboard: false,
  purchase_bill: true,
  purchase_dashboard: true,
  purchase_return: true,
  purchase_return_dashboard: true,
  stock_report: true,
  barcode_printing: true,
  pos_sales: true,
  pos_dashboard: true,
  sales_invoice: true,
  sales_invoice_dashboard: true,
  quotation_entry: true,
  quotation_dashboard: true,
  sale_order_entry: true,
  sale_order_dashboard: true,
  pending_order_items: true,
  sale_return: true,
  sale_return_dashboard: true,
  delivery_challan_entry: true,
  delivery_challan_dashboard: true,
  advance_booking_dashboard: true,
  discount_scheme_dashboard: false,
  reports_hub: true,
  business_insights: true,
  orphaned_products: true,
  customer_party_balances: true,
  supplier_party_balances: true,
  accounts_payments: true,
  stock_analysis: true,
  stock_ageing: true,
  daily_cashier_report: true,
  daily_tally: true,
  sale_analysis: true,
  einvoice_report: true,
  sales_report_customer: true,
  purchase_report_supplier: true,
  item_wise_sales: true,
  item_wise_stock: true,
  gst_register: true,
  product_tracking: true,
  price_history: true,
  gst_reports: true,
  sales_analytics: true,
  tally_export: true,
  accounting_reports_view: true,
  net_profit_analysis: true,
  hourly_sales_analysis: true,
  customer_ledger: true,
  customer_account_statement: true,
  customer_balance_activity: true,
  customer_audit_report: true,
  customer_points_report: true,
  customer_reviews: true,
  customer_notifications: true,
  payment_flow: true,
  cn_sr_adjustment_register: true,
  expense_salary_report: true,
  delivery_dashboard: true,
  delivery_update: true,
  delivery_whatsapp: true,
  accounts_dashboard: true,
  payments_dashboard: true,
  payment_recording: true,
  settings_view: true,
  website_settings: false,
  recycle_bin: true,
  user_rights: true,
  stock_adjustment: true,
  stock_transfer: true,
};

const defaultManagerMainMenu: Record<string, boolean> = {
  dashboard: true,
  master: true,
  inventory: true,
  sales: true,
  reports: true,
  // Dispatch and Delivery Status stay off until ticked (Dec 2026).
  delivery: false,
  accounts: true,
  settings: true,
};

const defaultManagerSpecialRights: Record<string, boolean> = {
  modify_records: true,
  delete_records: false,
  cancel_invoice: true,
  whatsapp_send: true,
  detail_accounting: true,
  export_data: true,
  audit_logs: false,
  view_gross_profit: false,
  ai_chatbot: true,
};

interface OrgMember {
  id: string;
  user_id: string;
  role: string;
  email?: string;
}

const UserRights = () => {
  const { currentOrganization, organizationRole, refetchOrganizations } = useOrganization();
  const { user: viewer } = useAuth();
  const queryClient = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [mainMenuEnabled, setMainMenuEnabled] = useState<Record<string, boolean>>({});
  const [specialPermissions, setSpecialPermissions] = useState<Record<string, boolean>>({});
  /** POS: most discount this user may give on a bill (%); "" = no limit (counter shifts, Nov 2026). */
  const [posDiscountLimit, setPosDiscountLimit] = useState("");
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>({});

  // Fetch organization members (excluding admins - they have full access)
  const { data: allMembers = [], isLoading: membersLoading } = useQuery({
    queryKey: ["org-members", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      
      const { data: session } = await supabase.auth.getSession();
      if (!session?.session?.access_token) return [];

      const response = await supabase.functions.invoke("get-users", {
        headers: { Authorization: `Bearer ${session.session.access_token}` },
      });

      if (response.error) throw response.error;
      
      const { data: orgMembers } = await supabase
        .from("organization_members")
        .select("*")
        .eq("organization_id", currentOrganization.id);
      
      const users = response.data?.users || response.data || [];
      const membersWithEmail = (orgMembers || []).map((member: any) => {
        const userInfo = users.find((u: any) => u.id === member.user_id);
        return {
          ...member,
          email: userInfo?.email || "Unknown",
        };
      });
      
      return membersWithEmail as OrgMember[];
    },
    enabled: !!currentOrganization?.id,
  });

  // A manager sets staff logins' rights only (the database refuses the rest).
  const members = useMemo(
    () => membersWhoseRightsCanBeSet(organizationRole, viewer?.id, allMembers),
    [organizationRole, viewer?.id, allMembers],
  );
  const managerScope = organizationRole === "manager";

  // Fetch user permissions
  const { data: userPermissions, isLoading: permissionsLoading } = useQuery({
    queryKey: ["user-permissions", currentOrganization?.id, selectedUserId],
    queryFn: async () => {
      if (!currentOrganization?.id || !selectedUserId) return null;
      
      const { data, error } = await supabase
        .from("user_permissions")
        .select("*")
        .eq("organization_id", currentOrganization.id)
        .eq("user_id", selectedUserId)
        .maybeSingle();
      
      if (error) throw error;
      return data;
    },
    enabled: !!currentOrganization?.id && !!selectedUserId,
  });

  // Get selected user's role
  const selectedUserRole = members.find(m => m.user_id === selectedUserId)?.role;

  // Update permissions when user selection changes
  useEffect(() => {
    if (userPermissions?.permissions) {
      const perms = userPermissions.permissions as Record<string, any>;
      const storedMenu = normalizeStoredMenuPermissions(
        perms.menu || (selectedUserRole === "manager" ? defaultManagerPermissions : defaultBasicPermissions),
      );
      // Newer report rights follow their older right until saved (same rule the menu uses).
      const menuPerms = applyMenuFallbacksWhenUnset(storedMenu);
      if (menuPerms.business_insights === undefined) {
        menuPerms.business_insights = true;
      }
      const mainMenus = perms.mainMenu || (selectedUserRole === 'manager' ? defaultManagerMainMenu : {});
      
      setPermissions(menuPerms);
      setMainMenuEnabled(mainMenus);
      const special = {
        ...(perms.special || (selectedUserRole === "manager" ? defaultManagerSpecialRights : {})),
      };
      // AI Assistant is on by default for every user/org unless explicitly disabled later.
      if (special.ai_chatbot === undefined) special.ai_chatbot = true;
      if (special.salesman_edit_order === undefined) special.salesman_edit_order = true;
      setSpecialPermissions(special);
      setColumnVisibility(perms.columns || {});
      const limit = (perms.limits as { pos_discount_percent?: unknown } | undefined)?.pos_discount_percent;
      setPosDiscountLimit(limit == null || limit === "" ? "" : String(limit));
    } else if (selectedUserId) {
      // Use manager defaults if user is a manager, otherwise use basic defaults
      if (selectedUserRole === 'manager') {
        setPermissions(defaultManagerPermissions);
        setMainMenuEnabled(defaultManagerMainMenu);
        setSpecialPermissions(defaultManagerSpecialRights);
      } else {
        setPermissions(defaultBasicPermissions);
        setMainMenuEnabled({
          dashboard: true,
          master: true,
          sales: true,
          reports: true,
        });
        setSpecialPermissions({ cancel_invoice: true, delete_records: false, ai_chatbot: true });
      }
      setColumnVisibility({});
      setPosDiscountLimit("");
    }
  }, [userPermissions, selectedUserId, selectedUserRole]);

  /** The rights on screen, in the shape that is stored. */
  const buildPermissionData = () => ({
    menu: normalizeStoredMenuPermissions(permissions),
    mainMenu: mainMenuEnabled,
    special: specialPermissions,
    columns: columnVisibility,
    limits: {
      pos_discount_percent:
        posDiscountLimit.trim() === "" ? null : Math.min(99, Math.max(0, Number(posDiscountLimit) || 0)),
    },
  });

  // An admin login with no saved rights has full access: saving a rights row for it would limit
  // every other screen, so its Dispatch / Delivery Status ticks are kept in the shop settings.
  const ownerOptInMode =
    organizationRole === "admin" && selectedUserRole === "admin" && !permissionsLoading && !userPermissions?.permissions;
  const ownerOptIn = optInMenusForUser(currentOrganization?.settings, selectedUserId);
  const [ownerOptInSaving, setOwnerOptInSaving] = useState<OptInMainMenu | typeof CANCEL_INVOICE_DASHBOARD_RIGHT | null>(null);
  const saveOwnerOptIn = async (id: OptInMainMenu | typeof CANCEL_INVOICE_DASHBOARD_RIGHT, on: boolean) => {
    const orgId = currentOrganization?.id;
    if (!orgId || !selectedUserId) return;
    setOwnerOptInSaving(id);
    try {
      // Re-read first so other settings written meanwhile are kept.
      const { data, error: readErr } = await supabase.from("organizations").select("settings").eq("id", orgId).maybeSingle();
      if (readErr) throw readErr;
      const current =
        data?.settings && typeof data.settings === "object" && !Array.isArray(data.settings)
          ? (data.settings as Record<string, unknown>)
          : {};
      const next = withOptInMenu(current, selectedUserId, id, on);
      const { error } = await supabase.from("organizations").update({ settings: next as Json }).eq("id", orgId);
      if (error) throw error;
      await refetchOrganizations();
      toast.success(
        id === CANCEL_INVOICE_DASHBOARD_RIGHT
          ? `Cancel Invoice ${on ? "shown" : "hidden"} on this admin's dashboards`
          : `${OPT_IN_MENU_LABELS[id].label} ${on ? "shown" : "hidden"} in this admin's menu`,
      );
    } catch (err) {
      toast.error("Could not save", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setOwnerOptInSaving(null);
    }
  };

  // "Copy to my other shops": the same rights for every login of this role in the owner's
  // other shops (a chain sets its managers' rights once).
  const isShopAdmin = organizationRole === "admin";
  const otherShops = useGroupShops(isShopAdmin).filter((shop) => shop.id !== currentOrganization?.id);
  const [copyTargets, setCopyTargets] = useState<string[] | null>(null);
  const chosenCopyTargets = copyTargets ?? otherShops.map((shop) => shop.id);
  const copyMutation = useMutation({
    mutationFn: () =>
      copyRightsToShops(supabase as never, {
        permissions: buildPermissionData(),
        role: selectedUserRole || "",
        targetOrganizationIds: chosenCopyTargets,
      }),
    onSuccess: (results) => {
      const nameOf = (id: string) => otherShops.find((shop) => shop.id === id)?.name ?? id;
      const failed = results.filter((r) => !r.ok);
      const empty = results.filter((r) => r.ok && r.logins === 0);
      const logins = results.reduce((sum, r) => sum + r.logins, 0);
      if (failed.length > 0) {
        toast.error(`Not copied to ${failed.map((f) => nameOf(f.organizationId)).join(", ")}`, {
          description: failed.map((f) => `${nameOf(f.organizationId)}: ${f.error}`).join("\n"),
        });
      } else {
        toast.success(`Rights copied to ${logins} ${selectedUserRole} login${logins === 1 ? "" : "s"} in ${results.length - empty.length} shop${results.length - empty.length === 1 ? "" : "s"}.`, {
          description: empty.length > 0 ? `No ${selectedUserRole} login in: ${empty.map((e) => nameOf(e.organizationId)).join(", ")}` : undefined,
        });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Save permissions mutation
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!currentOrganization?.id || !selectedUserId) {
        throw new Error("No user selected");
      }

      const permissionData = buildPermissionData();

      // Upsert avoids insert-vs-update races when the SELECT for an existing row
      // is blocked (e.g. manager loading another user's rights before RLS fix).
      const { error } = await supabase.from("user_permissions").upsert(
        {
          organization_id: currentOrganization.id,
          user_id: selectedUserId,
          permissions: permissionData,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "organization_id,user_id" },
      );

      if (error) {
        if (/row-level security/i.test(error.message || "")) {
          throw new Error("Not saved: only the shop admin can set this login's rights.");
        }
        throw error;
      }
    },
    onSuccess: () => {
      toast.success("User permissions saved successfully");
      queryClient.invalidateQueries({ queryKey: ["user-permissions"] });
      queryClient.invalidateQueries({ queryKey: ["user_permissions"] });
    },
    onError: (error: any) => {
      console.error("Save error:", error);
      const msg = String(error?.message || "");
      if (/row-level security|rls/i.test(msg)) {
        toast.error(
          "Cannot save user rights: your account must be an organization Admin or Manager for this shop. Platform admins need the updated permissions policy applied.",
        );
        return;
      }
      toast.error(msg || "Failed to save permissions");
    },
  });

  const toggleMainMenu = (menuId: string) => {
    setMainMenuEnabled((prev) => {
      const newEnabled = !prev[menuId];
      // If disabling main menu, disable all submenus
      if (!newEnabled) {
        const menu = menuStructure.find(m => m.id === menuId);
        if (menu) {
          const newPermissions = { ...permissions };
          menu.submenus.forEach(sub => {
            newPermissions[sub.id] = false;
          });
          setPermissions(newPermissions);
        }
      }
      return { ...prev, [menuId]: newEnabled };
    });
  };

  const toggleSubmenu = (submenuId: string) => {
    setPermissions((prev) => {
      const enabling = !prev[submenuId];
      if (enabling) {
        const parent = menuStructure.find((m) => m.submenus.some((s) => s.id === submenuId));
        if (parent) {
          setMainMenuEnabled((main) => ({ ...main, [parent.id]: true }));
        }
      }
      return { ...prev, [submenuId]: enabling };
    });
  };

  const toggleSpecialPermission = (id: string) => {
    setSpecialPermissions((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      // The database checks cancel_invoice when a bill is cancelled, so Cancel Invoice brings it
      // along; switching cancel_invoice off also takes the dashboard button away.
      if (id === CANCEL_INVOICE_DASHBOARD_RIGHT && next[id]) next.cancel_invoice = true;
      if (id === "cancel_invoice" && !next[id]) next[CANCEL_INVOICE_DASHBOARD_RIGHT] = false;
      return next;
    });
  };

  const toggleColumnVisibility = (moduleId: string, columnId: string) => {
    const key = `${moduleId}.${columnId}`;
    setColumnVisibility((prev) => ({ ...prev, [key]: prev[key] === false ? true : false }));
  };

  const selectAllSubmenus = (menuItem: typeof menuStructure[0]) => {
    const newPermissions = { ...permissions };
    menuItem.submenus.forEach((sub) => {
      newPermissions[sub.id] = true;
    });
    setPermissions(newPermissions);
  };

  const deselectAllSubmenus = (menuItem: typeof menuStructure[0]) => {
    const newPermissions = { ...permissions };
    menuItem.submenus.forEach((sub) => {
      newPermissions[sub.id] = false;
    });
    setPermissions(newPermissions);
  };

  if (!currentOrganization) {
    return (
      <div className="flex items-center justify-center h-96">
        <p className="text-muted-foreground">Please select an organization</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-4" data-testid="user-rights-page">
      {/* One sticky bar: title, user picker and Save, so nothing hides below a big header. */}
      <div className="sticky top-0 z-20 -mx-1 before:pointer-events-none before:absolute before:inset-x-0 before:-top-6 before:h-6 before:bg-background before:content-[''] flex flex-wrap items-center gap-3 rounded-xl border bg-white/95 px-3 py-2 shadow-sm backdrop-blur">
        <BackToDashboard />
        <h1 className="flex items-center gap-2 text-lg font-bold whitespace-nowrap">
          <Shield className="h-5 w-5 text-primary" />
          User Rights
        </h1>
        <div className="flex min-w-[260px] flex-1 items-center gap-2">
          <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
          {membersLoading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : members.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {managerScope
                ? "No staff logins to set rights for. A manager sets rights for staff logins only; the shop admin sets the rights of managers."
                : "No users found (admins have full access by default)"}
            </p>
          ) : (
            <Select value={selectedUserId} onValueChange={setSelectedUserId}>
              <SelectTrigger className="h-9 w-full max-w-sm">
                <SelectValue placeholder="Select a user to configure permissions" />
              </SelectTrigger>
              <SelectContent>
                {members.map((member) => (
                  <SelectItem key={member.user_id} value={member.user_id}>
                    {member.email} ({member.role})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {managerScope && members.length > 0 ? (
            <p className="text-xs text-muted-foreground" data-testid="user-rights-manager-note">
              You can set rights for staff logins only. The shop admin sets the rights of managers.
            </p>
          ) : null}
        </div>
        {selectedUserId ? (
          <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="h-9" data-testid="user-rights-save">
            {saveMutation.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
            Save Permissions
          </Button>
        ) : null}
      </div>

      {selectedUserId && (
        <>
          {/* Owner / admin with full access (no rights saved): only the off-by-default menus. */}
          {ownerOptInMode ? (
            <RightsSection
              title="Extra menus and buttons for this admin"
              hint="This admin has full access. Dispatch, Delivery Status and Cancel Invoice are hidden by default, even for admins: switch on to show them for this login. Delivery Status is not shown to a login that has Dispatch. Each switch saves at once."
              testId="user-rights-owner-opt-in"
            >
              <div className="grid grid-cols-1 divide-y md:grid-cols-2 md:divide-y-0">
                {OPT_IN_MAIN_MENUS.map((id) => (
                  <ToggleRow
                    key={id}
                    id={`owner-opt-in-${id}`}
                    label={OPT_IN_MENU_LABELS[id].label}
                    help={OPT_IN_MENU_LABELS[id].help}
                    checked={ownerOptIn[id] === true}
                    disabled={ownerOptInSaving !== null}
                    onChange={(v) => void saveOwnerOptIn(id, v)}
                  />
                ))}
                <ToggleRow
                  id="owner-opt-in-cancel-invoice"
                  label="Cancel Invoice"
                  help="Cancel Invoice / Cancel Selected on the Sale, Purchase and POS dashboards (reverses stock)"
                  checked={(ownerOptIn as Record<string, boolean>)[CANCEL_INVOICE_DASHBOARD_RIGHT] === true}
                  disabled={ownerOptInSaving !== null}
                  onChange={(v) => void saveOwnerOptIn(CANCEL_INVOICE_DASHBOARD_RIGHT, v)}
                />
              </div>
            </RightsSection>
          ) : null}

          {/* Menu Permissions: every main menu as a card, its screens listed with switches. */}
          <section>
            <div className="mb-2 flex flex-wrap items-baseline gap-x-3 px-1">
              <h2 className="text-base font-bold">Menu Access Rights</h2>
              <p className="text-xs text-muted-foreground">Switch a main menu on, then switch on the screens this login may open.</p>
            </div>
            {permissionsLoading ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <div className="columns-1 gap-3 md:columns-2 xl:columns-3" data-testid="user-rights-menus">
                {menuStructure.map((menuItem) => {
                  const Icon = menuItem.icon;
                  const isMainEnabled = mainMenuEnabled[menuItem.id] || false;
                  const enabledCount = menuItem.submenus.filter((sub) => permissions[sub.id]).length;
                  const total = menuItem.submenus.length;
                  return (
                    <div
                      key={menuItem.id}
                      className={cn(
                        "mb-3 break-inside-avoid overflow-hidden rounded-xl border bg-white shadow-sm",
                        isMainEnabled ? "border-emerald-200" : "border-slate-200",
                      )}
                      data-testid={`user-rights-menu-${menuItem.id}`}
                    >
                      <div
                        className={cn(
                          "flex items-center gap-2 px-3 py-2",
                          isMainEnabled ? "bg-emerald-50" : "bg-slate-50",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                            isMainEnabled ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-500",
                          )}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <label htmlFor={`main-${menuItem.id}`} className="min-w-0 flex-1 cursor-pointer">
                          <span className="block text-[15px] font-semibold leading-tight">{menuItem.name}</span>
                          {isOptInMainMenu(menuItem.id) && !isMainEnabled ? (
                            <span className="block text-xs text-muted-foreground" data-testid={`opt-in-menu-note-${menuItem.id}`}>
                              Off by default: switch on to show it in this login&apos;s main menu
                            </span>
                          ) : total > 0 ? (
                            <span className="block text-xs text-muted-foreground">
                              {isMainEnabled ? `${enabledCount} of ${total} on` : `Off · ${total} screens`}
                            </span>
                          ) : null}
                        </label>
                        {isMainEnabled && total > 0 ? (
                          <div className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              onClick={() => selectAllSubmenus(menuItem)}
                              className="rounded-md border border-emerald-300 bg-white px-2 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                            >
                              All
                            </button>
                            <button
                              type="button"
                              onClick={() => deselectAllSubmenus(menuItem)}
                              className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                            >
                              None
                            </button>
                          </div>
                        ) : null}
                        <SmallSwitch
                          id={`main-${menuItem.id}`}
                          checked={isMainEnabled}
                          onChange={() => toggleMainMenu(menuItem.id)}
                          label={`${menuItem.name} menu`}
                        />
                      </div>
                      {isMainEnabled && total > 0 ? (
                        <div className={cn("border-t", total > 8 ? "grid grid-cols-2" : "divide-y")}>
                          {menuItem.submenus.map((sub) => (
                            <ToggleRow
                              key={sub.id}
                              id={sub.id}
                              label={sub.name}
                              checked={permissions[sub.id] || false}
                              onChange={() => toggleSubmenu(sub.id)}
                              dense
                              bordered={total > 8}
                            />
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Special Rights */}
          <RightsSection title="Special Rights" hint="Extra actions this login may do">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
              {specialRights.map((right) => (
                <ToggleRow
                  key={right.id}
                  id={right.id}
                  label={right.name}
                  help={right.description}
                  checked={specialPermissions[right.id] || false}
                  onChange={() => toggleSpecialPermission(right.id)}
                  bordered
                />
              ))}
            </div>
          </RightsSection>

          {/* POS limits (counter shifts, Nov 2026): owners / admins are never limited. */}
          {selectedUserRole !== "admin" ? (
            <RightsSection title="POS limits" testId="user-rights-pos-limits">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                <Label htmlFor="pos-discount-limit" className="shrink-0 text-sm">Max discount on a POS bill</Label>
                <Input
                  id="pos-discount-limit"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={99}
                  className="h-8 w-24"
                  placeholder="No limit"
                  value={posDiscountLimit}
                  onChange={(e) => setPosDiscountLimit(e.target.value)}
                />
                <span className="text-sm text-muted-foreground">%</span>
                <span className="text-xs text-muted-foreground">
                  Line and flat discounts together, against MRP. Leave empty for no limit.
                </span>
              </div>
            </RightsSection>
          ) : null}

          {/* Column Visibility */}
          <RightsSection
            title="Column Visibility"
            hint="Show or hide columns on bill screens"
            icon={<Columns className="h-4 w-4" />}
          >
            <div className="divide-y">
              {columnConfig.map((module) => (
                <div key={module.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2">
                  <span className="w-60 shrink-0 text-sm font-semibold">{module.name}</span>
                  {module.columns.map((col) => {
                    const key = `${module.id}.${col.id}`;
                    const isVisible = columnVisibility[key] !== false;
                    return (
                      <label
                        key={col.id}
                        htmlFor={key}
                        className={cn(
                          "flex cursor-pointer items-center gap-2 rounded-full border px-2.5 py-1 text-sm",
                          isVisible ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-slate-200 bg-slate-50 text-slate-500",
                        )}
                      >
                        <SmallSwitch
                          id={key}
                          checked={isVisible}
                          onChange={() => toggleColumnVisibility(module.id, col.id)}
                          label={col.name}
                        />
                        {col.name}
                      </label>
                    );
                  })}
                </div>
              ))}
            </div>
          </RightsSection>

          {isShopAdmin && otherShops.length > 0 && selectedUserRole && selectedUserRole !== "admin" ? (
            <RightsSection
              title="Copy these rights to my other shops"
              icon={<Users className="h-4 w-4" />}
              testId="copy-rights-card"
            >
              <div className="space-y-2 px-3 py-2">
                <p className="text-sm text-muted-foreground">
                  Every <b>{selectedUserRole}</b> login in the shops ticked below gets the rights shown on this page
                  (as they are on screen now). Their present rights are replaced.
                </p>
                <div className="flex flex-wrap items-center gap-2" data-testid="copy-rights-shops">
                  {otherShops.map((shop) => (
                    <label key={shop.id} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1 text-sm">
                      <Checkbox
                        checked={chosenCopyTargets.includes(shop.id)}
                        onCheckedChange={(v) =>
                          setCopyTargets(
                            v === true
                              ? Array.from(new Set([...chosenCopyTargets, shop.id]))
                              : chosenCopyTargets.filter((id) => id !== shop.id),
                          )
                        }
                        aria-label={shop.name}
                      />
                      <span className="font-medium">{shop.name}</span>
                      <span className="text-xs text-muted-foreground">/{shop.slug}</span>
                    </label>
                  ))}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={copyMutation.isPending || chosenCopyTargets.length === 0}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Give these rights to every ${selectedUserRole} login in ${chosenCopyTargets.length} other shop${chosenCopyTargets.length === 1 ? "" : "s"}?\n\nTheir present rights will be replaced.`,
                        )
                      ) {
                        copyMutation.mutate();
                      }
                    }}
                    data-testid="copy-rights-button"
                  >
                    {copyMutation.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Users className="h-4 w-4 mr-2" />}
                    Copy to {chosenCopyTargets.length} shop{chosenCopyTargets.length === 1 ? "" : "s"}
                  </Button>
                </div>
              </div>
            </RightsSection>
          ) : null}
        </>
      )}
    </div>
  );
};

/** Small on/off switch (green when on), like the Field Sales app settings. */
function SmallSwitch({
  id,
  checked,
  onChange,
  disabled,
  label,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <SwitchPrimitives.Root
      id={id}
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onCheckedChange={(v) => onChange(v === true)}
      onClick={(e) => e.stopPropagation()}
      className="peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-emerald-600 data-[state=unchecked]:bg-slate-300"
    >
      <SwitchPrimitives.Thumb className="pointer-events-none block h-4 w-4 rounded-full bg-white shadow ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0" />
    </SwitchPrimitives.Root>
  );
}

/** One line: name (and short help) on the left, switch on the right; the whole line toggles. */
function ToggleRow({
  id,
  label,
  help,
  checked,
  onChange,
  disabled,
  dense,
  bordered,
}: {
  id: string;
  label: string;
  help?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  dense?: boolean;
  bordered?: boolean;
}) {
  return (
    <label
      htmlFor={id}
      title={help}
      className={cn(
        "flex cursor-pointer items-center justify-between gap-3 px-3 hover:bg-slate-50",
        dense ? "py-1" : "py-1.5",
        bordered && "border-b border-r border-slate-100",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <span className="min-w-0">
        <span className={cn("block text-sm leading-tight", checked ? "font-medium text-slate-900" : "text-slate-600")}>{label}</span>
        {help ? <span className="block truncate text-xs text-muted-foreground">{help}</span> : null}
      </span>
      <SmallSwitch id={id} checked={checked} onChange={onChange} disabled={disabled} label={label} />
    </label>
  );
}

function RightsSection({
  title,
  hint,
  icon,
  testId,
  children,
}: {
  title: string;
  hint?: string;
  icon?: React.ReactNode;
  testId?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border bg-white shadow-sm" data-testid={testId}>
      <div className="flex flex-wrap items-baseline gap-x-3 border-b bg-slate-50 px-3 py-2">
        <h2 className="flex items-center gap-2 text-base font-bold">
          {icon}
          {title}
        </h2>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

export default UserRights;
