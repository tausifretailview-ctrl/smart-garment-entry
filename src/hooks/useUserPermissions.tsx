import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { isMenuPermissionGranted } from "@/lib/menuPermissions";
import { isOptInMenuShown, optInMenusForUser, type OptInMainMenu } from "@/lib/optInMenus";
import { CANCEL_INVOICE_DASHBOARD_RIGHT } from "@/lib/cancelInvoiceRight";
import { acquireSharedChannel } from "@/lib/sharedRealtimeChannel";

interface UserPermissions {
  menu: Record<string, boolean>;
  mainMenu: Record<string, boolean>;
  special: Record<string, boolean>;
  columns?: Record<string, boolean>;
  /** POS discount limit per cashier (User Rights → POS limits). */
  limits?: { pos_discount_percent?: number | null };
}

export const useUserPermissions = () => {
  const { user } = useAuth();
  const { currentOrganization, organizationRole } = useOrganization();
  const queryClient = useQueryClient();

  const userId = user?.id;
  const orgId = currentOrganization?.id;

  // Single shared query across the entire app — deduplicated by react-query
  const { data: permissions = null, isLoading, isFetching, fetchStatus } = useQuery({
    queryKey: ["user_permissions", userId, orgId],
    enabled: !!userId && !!orgId,
    staleTime: 5 * 60 * 1000, // 5 minutes — permissions rarely change
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    retry: 1,
    queryFn: async (): Promise<UserPermissions | null> => {
      const { data, error } = await supabase
        .from("user_permissions")
        .select("permissions")
        .eq("organization_id", orgId!)
        .eq("user_id", userId!)
        .maybeSingle();
      if (error) {
        console.error("Error fetching user permissions:", error);
        return null;
      }
      return (data?.permissions as unknown as UserPermissions) ?? null;
    },
  });

  // Realtime listener — one channel per user+org shared by every screen that uses this
  // hook (40+). Each screen used to open and remove it itself, and supabase-js dedupes
  // channels by topic, so the first screen to unmount closed it for the menu and layout
  // too and the next screen reopened it on every page switch.
  useEffect(() => {
    if (!userId || !orgId) return;
    return acquireSharedChannel(supabase, `user-permissions-${userId}-${orgId}`, () =>
      supabase
        .channel(`user-permissions-${userId}-${orgId}`)
        .on("postgres_changes", {
          event: "*",
          schema: "public",
          table: "user_permissions",
          filter: `user_id=eq.${userId}`,
        }, (payload) => {
          // The filter is by login only: a login in several shops (the owner) also hears its
          // other shops' rows. Only this shop's row may replace this shop's rights.
          if ((payload.new as any)?.organization_id !== orgId) return;
          if (payload.new && (payload.new as any).permissions) {
            queryClient.setQueryData(
              ["user_permissions", userId, orgId],
              (payload.new as any).permissions as UserPermissions
            );
          }
        })
        .subscribe(),
    );
  }, [userId, orgId, queryClient]);

  const loading = isLoading;

  // Helper to check if a specific menu item is accessible
  const hasMenuAccess = (menuId: string): boolean => {
    return isMenuPermissionGranted(permissions, menuId);
  };

  // Helper to check if a main menu category is enabled
  const hasMainMenuAccess = (mainMenuId: string): boolean => {
    // If no permissions set or admin, allow all
    if (permissions === null) return true;
    return permissions.mainMenu?.[mainMenuId] === true;
  };

  // Special rights that stay off until explicitly enabled in User Rights (even for org admins).
  const OPT_IN_SPECIAL_PERMISSIONS = new Set(["system_health", "pos_margin_indicator", "dc_only", "sale_bill_purchase_cost"]);
  // Special rights enabled by default for all users/orgs when the key is missing.
  // salesman_edit_order: Field Sales "Edit" on the salesman's own pending orders (SQL 110).
  const DEFAULT_ON_SPECIAL_PERMISSIONS = new Set(["ai_chatbot", "salesman_edit_order"]);

  // Helper to check special permissions
  const hasSpecialPermission = (permissionId: string): boolean => {
    // Cancel Invoice on the Sale / Purchase / POS dashboards: hidden for everyone, owners too,
    // until User Rights switches it on (Tausif, 1 Jan 2027). An owner with no rights saved keeps
    // the switch in the shop settings, like the Dispatch menu.
    if (permissionId === CANCEL_INVOICE_DASHBOARD_RIGHT && permissions === null) {
      return (optInMenusForUser(currentOrganization?.settings, userId) as Record<string, boolean>)[
        CANCEL_INVOICE_DASHBOARD_RIGHT
      ] === true;
    }
    if (permissions === null) {
      if (OPT_IN_SPECIAL_PERMISSIONS.has(permissionId)) return false;
      return true;
    }
    const value = permissions.special?.[permissionId];
    if (value === undefined && DEFAULT_ON_SPECIAL_PERMISSIONS.has(permissionId)) {
      return true;
    }
    return value === true;
  };

  // Helper to check column visibility
  const isColumnVisible = (module: string, columnId: string): boolean => {
    if (permissions === null) return true;
    const key = `${module}.${columnId}`;
    return permissions.columns?.[key] !== false;
  };

  // Dispatch / Delivery Status: hidden until User Rights gives them to this login, even the owner.
  // Delivery Status stays hidden while the login has Dispatch (Dec 2026).
  const hasOptInMenu = (menuId: OptInMainMenu): boolean =>
    isOptInMenuShown(menuId, permissions, currentOrganization?.settings, userId);

  // Check if user is admin with full access (only when no custom permissions are set)
  const isAdmin = organizationRole === "admin" && permissions === null;

  return {
    permissions,
    loading,
    isFetching,
    fetchStatus,
    isAdmin,
    hasMenuAccess,
    hasMainMenuAccess,
    hasSpecialPermission,
    hasOptInMenu,
    isColumnVisible,
  };
};
