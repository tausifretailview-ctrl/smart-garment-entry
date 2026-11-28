import { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Header } from "@/components/Header";
import { AppSidebar } from "@/components/AppSidebar";
import { SidebarExpandStrip } from "@/components/SidebarExpandStrip";
import { WindowTabsBar } from "@/components/WindowTabsBar";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { ChatProvider } from "@/contexts/ChatContext";
import { LazyFloatingChatButton } from "@/components/lazyFloatingWidgets";
import { FloatingWhatsAppInbox } from "@/components/FloatingWhatsAppInbox";
import { WhatsAppMessageNotifier } from "@/components/WhatsAppMessageNotifier";
import { ShopChatHost } from "@/components/shop-chat/ShopChatHost";
import { StorefrontEnquiryNotifier } from "@/components/StorefrontEnquiryNotifier";
import { CustomerReviewNotifier } from "@/components/CustomerReviewNotifier";
import { OrgMoneyRealtimeInvalidation } from "@/hooks/useOrgMoneyRealtimeInvalidation";
import { LiveStockRefresh } from "@/hooks/useLiveStockRefresh";
import { AlertPopupHost } from "@/components/alert-popups/AlertPopupHost";
import { PlannerMorningAlert } from "@/components/planner/PlannerMorningAlert";
import { OfflineIndicator } from "@/components/mobile/OfflineIndicator";
import { MobileScanProvider } from "@/contexts/MobileScanContext";
import { StatusBar } from "@/components/StatusBar";
import { DesktopViewEscapeHatch, DesktopViewToggle } from "@/components/mobile/DesktopViewToggle";
import { IdleMount } from "@/components/IdleMount";
import { DashboardToolbarProvider } from "@/contexts/DashboardToolbarContext";
import { readSidebarLockedOpen } from "@/lib/sidebarPreference";
import { isHideGlobalHeaderPath, isNoSidebarEntryPath } from "@/lib/entryPageLayout";
import { useForceDesktopView } from "@/hooks/useDesktopViewPreference";
import { cn } from "@/lib/utils";
import { CommandPaletteProvider } from "@/contexts/CommandPaletteContext";
import { CommandPaletteHost } from "@/components/command-palette/CommandPaletteHost";
import { ActivityCenterProvider } from "@/contexts/ActivityCenterContext";

interface DesktopAppShellProps {
  children: ReactNode;
  className?: string;
}

/**
 * Single sticky desktop chrome: left menu + header + window tabs.
 * POS / Sale Bill / Purchase Bill: no sidebar or global menu bar.
 * Sale Order, Quotation, Delivery Challan, Purchase Return, etc.: sidebar only (no top menu/shortcuts).
 */
export function DesktopAppShell({ children, className }: DesktopAppShellProps) {
  const location = useLocation();
  const billingFullScreen = isNoSidebarEntryPath(location.pathname);
  const hideTopChrome = isHideGlobalHeaderPath(location.pathname);
  const forceDesktopView = useForceDesktopView();

  return (
    <ChatProvider>
      <DashboardToolbarProvider>
        <MobileScanProvider>
          <CommandPaletteProvider>
          <ActivityCenterProvider>
          <SidebarProvider defaultOpen={readSidebarLockedOpen()}>
            <OfflineIndicator />

            <div className={cn("flex h-full min-h-0 w-full flex-1 bg-[var(--erp-bg)] overflow-hidden", className)}>
              {!billingFullScreen && <AppSidebar />}
              {!billingFullScreen && <SidebarExpandStrip />}
              <SidebarInset className="flex min-h-0 flex-1 flex-col min-w-0 overflow-hidden">
                {!billingFullScreen && !hideTopChrome && (
                  <div className="erp-chrome-stack">
                    <Header />
                    <WindowTabsBar />
                  </div>
                )}
                {/* Switch-back banner: force-desktop widens viewport so lg:hidden cannot be used. */}
                {forceDesktopView && !billingFullScreen && !hideTopChrome && (
                  <div className="px-3 pt-2 shrink-0">
                    <DesktopViewToggle variant="banner" />
                  </div>
                )}
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden h-full">{children}</div>
                {!billingFullScreen && <StatusBar />}
              </SidebarInset>
            </div>

            <WhatsAppMessageNotifier />
            <ShopChatHost />
            <StorefrontEnquiryNotifier />
            <CustomerReviewNotifier />
            {/* Live money + stock across tabs and computers. The page layouts that mount these
                (Layout, FullScreenLayout) return early inside this shared shell, so on desktop
                they never ran. */}
            <OrgMoneyRealtimeInvalidation />
            <LiveStockRefresh />
            <IdleMount>
              <AlertPopupHost />
            </IdleMount>
            <IdleMount>
              <PlannerMorningAlert />
            </IdleMount>
            <IdleMount>
              <div className="hidden lg:contents">
                <FloatingWhatsAppInbox />
                <LazyFloatingChatButton />
              </div>
            </IdleMount>
            <DesktopViewEscapeHatch />
            <CommandPaletteHost />
          </SidebarProvider>
          </ActivityCenterProvider>
          </CommandPaletteProvider>
        </MobileScanProvider>
      </DashboardToolbarProvider>
    </ChatProvider>
  );
}
