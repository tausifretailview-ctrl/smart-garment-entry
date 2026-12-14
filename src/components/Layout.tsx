import { ReactNode, useEffect } from "react";
import { Header } from "@/components/Header";
import { AppSidebar } from "@/components/AppSidebar";
import { SidebarExpandStrip } from "@/components/SidebarExpandStrip";
import { WindowTabsBar } from "@/components/WindowTabsBar";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { KeyboardShortcutsModal, useKeyboardShortcuts } from "@/components/KeyboardShortcutsModal";
import { ChatProvider } from "@/contexts/ChatContext";
import { LazyFloatingChatButton } from "@/components/lazyFloatingWidgets";
import { FloatingWhatsAppInbox } from "@/components/FloatingWhatsAppInbox";
import { WhatsAppMessageNotifier } from "@/components/WhatsAppMessageNotifier";
import { ShopChatHost } from "@/components/shop-chat/ShopChatHost";
import { StorefrontEnquiryNotifier } from "@/components/StorefrontEnquiryNotifier";
import { CustomerReviewNotifier } from "@/components/CustomerReviewNotifier";
import { AlertPopupHost } from "@/components/alert-popups/AlertPopupHost";
import { PlannerMorningAlert } from "@/components/planner/PlannerMorningAlert";
import { OwnerBottomNav } from "@/components/mobile/OwnerBottomNav";
import { MobileAppHeader } from "@/components/mobile/MobileAppHeader";
import { PwaInstallBanner } from "@/components/mobile/PwaInstallBanner";
import { OfflineIndicator } from "@/components/mobile/OfflineIndicator";
import { MobileScanProvider } from "@/contexts/MobileScanContext";
import { StatusBar } from "@/components/StatusBar";
import { IdleMount } from "@/components/IdleMount";
import { initUIScale } from "@/components/UIScaleSelector";
import { useLocation } from "react-router-dom";
import { DashboardToolbarProvider } from "@/contexts/DashboardToolbarContext";
import { mobileFullscreenMainClass, mobileMainContentScrollClass, mobileMainOverflowClass } from "@/lib/mobileShell";
import { useForceDesktopView, useShowDesktopChrome } from "@/hooks/useDesktopViewPreference";
import { DesktopViewToggle, DesktopViewEscapeHatch } from "@/components/mobile/DesktopViewToggle";
import { useTabCacheLayout } from "@/contexts/TabCacheLayoutContext";
import { cn } from "@/lib/utils";
import { readSidebarLockedOpen } from "@/lib/sidebarPreference";
import { isFillHeightDashboardPath, isHideGlobalHeaderPath, isMainDashboardPath, isSidebarOnlyWorkspacePath } from "@/lib/entryPageLayout";
import { useSharedAppShell } from "@/contexts/SharedAppShellContext";
import { ActivityCenterProvider } from "@/contexts/ActivityCenterContext";
import { OrgMoneyRealtimeInvalidation } from "@/hooks/useOrgMoneyRealtimeInvalidation";
import { LiveStockRefresh } from "@/hooks/useLiveStockRefresh";

interface LayoutProps {
  children: ReactNode;
}

export const Layout = ({ children }: LayoutProps) => {
  const { isOpen, setIsOpen } = useKeyboardShortcuts("general");
  const location = useLocation();
  const isSalesInvoicePage = /\/sales-invoice(\/|$)/.test(location.pathname);
  const hideTopChrome = isHideGlobalHeaderPath(location.pathname);
  const isSidebarOnlyPage = isSidebarOnlyWorkspacePath(location.pathname);
  const isFillHeightDashboard = isFillHeightDashboardPath(location.pathname);
  const isMainDashboard = isMainDashboardPath(location.pathname);
  const isFullHeightWorkspace = isSidebarOnlyPage || isFillHeightDashboard || isMainDashboard;
  const showDesktopChrome = useShowDesktopChrome();
  const forceDesktopView = useForceDesktopView();
  const inTabCachePane = useTabCacheLayout();
  const sharedShell = useSharedAppShell();

  useEffect(() => {
    initUIScale();
  }, []);

  if (sharedShell) {
    return (
      <main
        className={cn(
          "flex flex-1 flex-col min-h-0 min-w-0 relative z-[1]",
          // A kept tab pane is shown again with display:none → block, which restarts a CSS
          // animation: the page faded and slid up 10px on every switch back (Dec 2026 flicker).
          !inTabCachePane && "animate-fade-in",
          isFullHeightWorkspace
            ? "overflow-hidden p-0"
            : "overflow-y-auto tab-scroll-stable p-3 sm:p-4 pb-14",
          inTabCachePane && "data-tab-scroll",
        )}
      >
        {children}
      </main>
    );
  }

  return (
    <ChatProvider>
      <DashboardToolbarProvider>
        <MobileScanProvider>
          <ActivityCenterProvider>
          <SidebarProvider defaultOpen={readSidebarLockedOpen()}>
            <OfflineIndicator />

            <div
              className={cn(
                "flex w-full bg-background",
                inTabCachePane
                  ? "h-full min-h-0 overflow-hidden"
                  : "min-h-screen",
              )}
            >
              {showDesktopChrome && <AppSidebar />}
              {showDesktopChrome && <SidebarExpandStrip />}
              <SidebarInset
                className={cn(
                  "flex flex-col flex-1 min-w-0 min-h-0",
                  inTabCachePane && "!min-h-0 h-full overflow-hidden",
                )}
              >
                {!isSalesInvoicePage && (
                  <>
                    {showDesktopChrome && !hideTopChrome && (
                      <div className="erp-chrome-stack">
                        <Header />
                        <WindowTabsBar />
                      </div>
                    )}
                    {!showDesktopChrome && <MobileAppHeader />}
                    {showDesktopChrome && !hideTopChrome && (
                      <div className={cn("px-3 pt-2", !forceDesktopView && "lg:hidden")}>
                        <DesktopViewToggle variant="banner" />
                      </div>
                    )}
                  </>
                )}
                <main
                  className={
                    isSalesInvoicePage
                      ? mobileFullscreenMainClass
                      : isFullHeightWorkspace
                        ? cn(
                            "flex-1 min-h-0 relative z-[1] min-w-0 p-0",
                            !inTabCachePane && "animate-fade-in",
                            // Phone: a page with no scroll box of its own scrolls here.
                            showDesktopChrome ? "overflow-hidden" : mobileMainOverflowClass,
                            inTabCachePane && "data-tab-scroll",
                          )
                        : showDesktopChrome
                          ? cn(
                              "flex-1 min-h-0 overflow-y-auto tab-scroll-stable relative z-[1] min-w-0 p-3 sm:p-4",
                              !inTabCachePane && "animate-fade-in",
                              inTabCachePane && "data-tab-scroll",
                            )
                          : `${mobileMainContentScrollClass} mobile-page-enter`
                  }
                >
                  {children}
                </main>
                {showDesktopChrome && <StatusBar />}
              </SidebarInset>
            </div>

            {!showDesktopChrome && <OwnerBottomNav />}
            <IdleMount>
              <PwaInstallBanner />
            </IdleMount>

            <KeyboardShortcutsModal open={isOpen} onOpenChange={setIsOpen} context="general" />
            <WhatsAppMessageNotifier />
            <ShopChatHost />
            <StorefrontEnquiryNotifier />
            <CustomerReviewNotifier />
            <IdleMount>
              <AlertPopupHost />
            </IdleMount>
            <IdleMount>
              <PlannerMorningAlert />
            </IdleMount>
            <OrgMoneyRealtimeInvalidation />
            <LiveStockRefresh />
            <IdleMount>
              <div className="hidden lg:contents">
                <FloatingWhatsAppInbox />
                <LazyFloatingChatButton />
              </div>
            </IdleMount>
            <DesktopViewEscapeHatch />
          </SidebarProvider>
          </ActivityCenterProvider>
        </MobileScanProvider>
      </DashboardToolbarProvider>
    </ChatProvider>
  );
};
