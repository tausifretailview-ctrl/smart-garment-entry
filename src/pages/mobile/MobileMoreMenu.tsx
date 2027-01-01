import { MobileHubHeader } from "@/components/mobile/MobileHubHeader";
import {
  BarChart3,
  FileText,
  Receipt,
  TrendingUp,
  Settings,
  User,
  HelpCircle,
  LogOut,
  Package,
  Wallet,
  IndianRupee,
  ShoppingBag,
  ShoppingCart,
  BookOpen,
  ShieldCheck,
  Users,
  Building2,
  Store,
  Database,
  History,
  BellRing,
  CalendarDays,
  Camera,
  BookImage,
  Repeat,
  MessageSquareText,
} from "lucide-react";
import { useCallback, useState } from "react";
import { ContactSupportSheet } from "@/components/support/ContactSupportSheet";
import { useQueryClient } from "@tanstack/react-query";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { PullToRefreshIndicator } from "@/components/mobile/PullToRefreshIndicator";
import { invalidateActiveHubQueries } from "@/lib/mobileHubRefresh";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useNavigate } from "react-router-dom";
import { OwnerShopSwitcherSheet, useOwnerShopSwitch } from "@/components/mobile/OwnerShopSwitcher";
import { LEGAL_PATHS } from "@/lib/legalDocs";
import { useAuth } from "@/contexts/AuthContext";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useUserRoles } from "@/hooks/useUserRoles";
import { cn } from "@/lib/utils";
import { useOwnerAlertUnreadCount } from "@/hooks/useOwnerAlertHistory";
import { usePlannerDueCount } from "@/hooks/usePlannerDueCount";
import { useGroupShops } from "@/hooks/useGroupShops";
import { DesktopViewToggle } from "@/components/mobile/DesktopViewToggle";
import { MobileThemeToggle } from "@/components/mobile/MobileThemeToggle";
import { MobileDcToggle } from "@/components/mobile/MobileDcToggle";
import {
  MOBILE_ACCOUNTS_PATH,
  MOBILE_POS_PATH,
  MOBILE_PURCHASE_ENTRY_PATH,
  MOBILE_REPORTS_PATH,
  MOBILE_SALES_PATH,
} from "@/lib/mobileShell";

interface MenuItem {
  icon: React.ElementType;
  label: string;
  path?: string;
  action?: () => void;
  color?: string;
  badge?: number;
  /** The page is for admin / manager only: a staff login does not see the row. */
  managerOnly?: boolean;
}

interface MenuSection {
  title: string;
  items: MenuItem[];
}

export default function MobileMoreMenu() {
  const { orgNavigate } = useOrgNavigation();
  const { signOut } = useAuth();
  const { hasMenuAccess, hasSpecialPermission, isAdmin: isAdminPermissions } = useUserPermissions();
  const { isAdmin, isManager } = useUserRoles();
  // Same gate as desktop Tools → Activity Log; the route allows admin / manager.
  const canSeeActivityLog = (isAdmin || isManager) && hasSpecialPermission("audit_logs");
  const canAccessWebsite = isAdmin || isAdminPermissions || hasMenuAccess("website_settings");
  const { canSee: canSeeNotifications, unread: unreadNotifications } = useOwnerAlertUnreadCount();
  const canSeePlanner = isAdminPermissions || hasMenuAccess("planner");
  const plannerDue = usePlannerDueCount(canSeePlanner);
  // Owner of several shops (admin in each): every shop's transactions in one list.
  const groupShops = useGroupShops(isAdmin);
  // Product photos from the phone: who may edit products (Product Master rights).
  const canEditPhotos = isAdmin || isAdminPermissions || hasMenuAccess("product_master") || hasMenuAccess("product_entry");
  // Product Catalogue PDF on WhatsApp: User Rights → Product Catalogue (follows Stock Report until saved).
  const canUseCatalogue = isAdmin || isAdminPermissions || hasMenuAccess("product_catalogue");
  const queryClient = useQueryClient();
  const { scrollRef, isRefreshing, pullHandlers } = usePullToRefresh(
    useCallback(() => invalidateActiveHubQueries(queryClient), [queryClient]),
  );

  const [supportOpen, setSupportOpen] = useState(false);
  const shopSwitch = useOwnerShopSwitch();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
  };

  // Rows whose page is for admin / manager (the route sends anyone else back to Home).
  const canManage = isAdmin || isManager;
  // The WhatsApp phone app (message logs, linking, bulk): it shows each login only what User Rights give.
  const canOpenWhatsApp = canManage || hasMenuAccess("whatsapp_logs") || hasMenuAccess("bulk_whatsapp");
  const allSections: MenuSection[] = [
    {
      title: "Billing",
      items: [
        { icon: ShoppingCart, label: "POS Bill", path: MOBILE_POS_PATH, color: "text-primary" },
        { icon: ShoppingBag, label: "Purchase Bill", path: MOBILE_PURCHASE_ENTRY_PATH, color: "text-orange-500", managerOnly: true },
        { icon: IndianRupee, label: "Sales list", path: MOBILE_SALES_PATH, color: "text-emerald-500" },
        ...(canSeePlanner
          ? [{ icon: CalendarDays, label: "Planner", path: "/planner", color: "text-rose-500", badge: plannerDue } satisfies MenuItem]
          : []),
        ...(canSeeNotifications
          ? [
              {
                icon: BellRing,
                label: "Notifications",
                path: "/notifications",
                color: "text-rose-500",
                badge: unreadNotifications,
              } satisfies MenuItem,
            ]
          : []),
      ],
    },
    {
      title: "Transaction Summaries",
      items: [
        ...(groupShops.length > 1
          ? [{ icon: Store, label: "All Shops", path: "/owner-all-shops", color: "text-sky-600" } satisfies MenuItem]
          : []),
        { icon: ShoppingBag, label: "Purchases", path: "/owner-purchases", color: "text-blue-500" },
        { icon: Package, label: "Stock", path: "/owner-stock", color: "text-amber-500" },
        ...(canEditPhotos
          ? [{ icon: Camera, label: "Product photos", path: "/owner-photos", color: "text-orange-500" } satisfies MenuItem]
          : []),
        ...(canUseCatalogue
          ? [{ icon: BookImage, label: "Product Catalogue", path: "/owner-catalogue", color: "text-emerald-600" } satisfies MenuItem]
          : []),
        { icon: Wallet, label: "Accounts", path: MOBILE_ACCOUNTS_PATH, color: "text-indigo-500" },
        ...(canOpenWhatsApp
          ? [{ icon: MessageSquareText, label: "WhatsApp", path: "/whatsapp-app", color: "text-green-600" } satisfies MenuItem]
          : []),
        { icon: Receipt, label: "Payments", path: "/payments-dashboard", color: "text-teal-500", managerOnly: true },
      ],
    },
    {
      title: "Reports",
      items: [
        { icon: BarChart3, label: "All Reports", path: MOBILE_REPORTS_PATH, color: "text-blue-700" },
        { icon: Package, label: "Size-wise Stock", path: `${MOBILE_REPORTS_PATH}?report=size-wise-stock`, color: "text-indigo-600" },
        { icon: Users, label: "Customer Balance", path: `${MOBILE_REPORTS_PATH}?report=customer-balance`, color: "text-blue-600" },
        { icon: Building2, label: "Supplier Balance", path: `${MOBILE_REPORTS_PATH}?report=supplier-balance`, color: "text-orange-600" },
        { icon: TrendingUp, label: "Business Report", path: "/daily-cashier-report", color: "text-blue-700" },
        { icon: Package, label: "Stock Report", path: "/stock-report", color: "text-sky-700" },
        { icon: Receipt, label: "GST Reports", path: "/gst-reports", color: "text-amber-600", managerOnly: true },
        { icon: BookOpen, label: "Customer Ledger", path: "/customer-ledger-report", color: "text-blue-600" },
        { icon: ShieldCheck, label: "Customer Audit", path: "/customer-audit-report", color: "text-indigo-600" },
        { icon: FileText, label: "Purchase Bills", path: "/purchase-bills", color: "text-orange-600", managerOnly: true },
        ...(canSeeActivityLog
          ? [{ icon: History, label: "Activity Log", path: "/audit-log", color: "text-red-600" } satisfies MenuItem]
          : []),
      ],
    },
    {
      title: "Settings",
      items: [
        ...(shopSwitch.canSwitch
          ? [{ icon: Repeat, label: "Switch shop", action: () => shopSwitch.setOpen(true), color: "text-sky-600" } satisfies MenuItem]
          : []),
        { icon: Settings, label: "App Settings", path: "/settings", color: "text-slate-500", managerOnly: true },
        ...(canAccessWebsite
          ? [{ icon: Store, label: "Website", path: "/website", color: "text-sky-500", managerOnly: true } satisfies MenuItem]
          : []),
        { icon: Database, label: "Backup", path: "/backup", color: "text-emerald-500", managerOnly: true },
        { icon: Settings, label: "Sale Settings", path: "/sale-settings", color: "text-blue-500", managerOnly: true },
        { icon: User, label: "Profile", path: "/profile", color: "text-blue-500" },
        { icon: HelpCircle, label: "Help & Support", action: () => setSupportOpen(true), color: "text-teal-500" },
        { icon: ShieldCheck, label: "Privacy Policy", action: () => navigate(LEGAL_PATHS.privacy), color: "text-slate-500" },
        { icon: FileText, label: "Terms of Use", action: () => navigate(LEGAL_PATHS.terms), color: "text-slate-500" },
        { icon: LogOut, label: "Sign Out", action: handleSignOut, color: "text-red-500" },
      ],
    },
  ];

  const menuSections = allSections
    .map((section) => ({ ...section, items: section.items.filter((item) => !item.managerOnly || canManage) }))
    .filter((section) => section.items.length > 0);

  const handleItemClick = (item: MenuItem) => {
    if (item.action) {
      item.action();
    } else if (item.path) {
      orgNavigate(item.path);
    }
  };

  return (
    <div
      ref={scrollRef}
      className="h-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-background pb-24"
      {...pullHandlers}
    >
      <PullToRefreshIndicator visible={isRefreshing} />
      <MobileHubHeader title="Menu" subtitle="Billing, reports and settings" />

      <div className="px-4 py-4 space-y-6">
        <div className="bg-card rounded-2xl border border-border/60 shadow-sm overflow-hidden divide-y divide-border/60">
          <MobileThemeToggle />
          <DesktopViewToggle variant="menu-row" />
          <MobileDcToggle />
        </div>

        {menuSections.map((section) => (
          <div key={section.title}>
            <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-3 px-1">
              {section.title}
            </h2>
            <div className="grid grid-cols-4 gap-2.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => handleItemClick(item)}
                    className={cn(
                      "flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl",
                      "bg-card border border-border/60 shadow-sm",
                      "active:scale-95 active:bg-muted/50 touch-manipulation",
                    )}
                  >
                    <div className="relative w-10 h-10 rounded-xl bg-muted/50 flex items-center justify-center">
                      <Icon className={cn("h-5 w-5", item.color || "text-foreground")} />
                      {item.badge ? (
                        <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center leading-none">
                          {item.badge > 99 ? "99+" : item.badge}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-[10px] font-medium text-foreground text-center leading-tight">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="px-4 py-6 text-center">
        <p className="text-xs text-muted-foreground">EzzyERP</p>
        <p className="text-xs text-muted-foreground mt-1">Made with ❤️ in India</p>
      </div>

      <ContactSupportSheet open={supportOpen} onOpenChange={setSupportOpen} />
      <OwnerShopSwitcherSheet shopSwitch={shopSwitch} />
    </div>
  );
}
