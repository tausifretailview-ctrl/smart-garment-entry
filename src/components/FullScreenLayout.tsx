import { ReactNode, useEffect } from "react";
import { Header } from "@/components/Header";
import { AppSidebar } from "@/components/AppSidebar";
import { SidebarExpandStrip } from "@/components/SidebarExpandStrip";
import { WindowTabsBar } from "@/components/WindowTabsBar";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { ChatProvider } from "@/contexts/ChatContext";
import { LazyFloatingChatButton } from "@/components/lazyFloatingWidgets";
import { WhatsAppMessageNotifier } from "@/components/WhatsAppMessageNotifier";
import { ShopChatHost } from "@/components/shop-chat/ShopChatHost";
import { StorefrontEnquiryNotifier } from "@/components/StorefrontEnquiryNotifier";
import { CustomerReviewNotifier } from "@/components/CustomerReviewNotifier";
import { OwnerBottomNav } from "@/components/mobile/OwnerBottomNav";
import { MobileAppHeader } from "@/components/mobile/MobileAppHeader";
import { PwaInstallBanner } from "@/components/mobile/PwaInstallBanner";
import { OfflineIndicator } from "@/components/mobile/OfflineIndicator";
import { MobileScanProvider } from "@/contexts/MobileScanContext";
import { StatusBar } from "@/components/StatusBar";
import { useLocation } from "react-router-dom";
import { DashboardToolbarProvider } from "@/contexts/DashboardToolbarContext";
import {
  mobileFullscreenMainClass,
  mobileMainContentClass,
  mobileMainContentScrollClass,
  mobileMainOverflowClass,
  mobileShellInsetClass,
  mobileShellOuterClass,
} from "@/lib/mobileShell";
import { useForceDesktopView, useShowDesktopChrome } from "@/hooks/useDesktopViewPreference";
import { DesktopViewToggle, DesktopViewEscapeHatch } from "@/components/mobile/DesktopViewToggle";
import { IdleMount } from "@/components/IdleMount";
import { entryPageLayoutMainClass, isEntryFullscreenPath, isFillHeightShellPath, isHideGlobalHeaderPath, isNoSidebarEntryPath } from "@/lib/entryPageLayout";
import { initUIScale } from "@/components/UIScaleSelector";
import { readSidebarLockedOpen } from "@/lib/sidebarPreference";
import { useSharedAppShell } from "@/contexts/SharedAppShellContext";
import { useTabCacheLayout } from "@/contexts/TabCacheLayoutContext";
import { OrgMoneyRealtimeInvalidation } from "@/hooks/useOrgMoneyRealtimeInvalidation";
import { LiveStockRefresh } from "@/hooks/useLiveStockRefresh";
import { cn } from "@/lib/utils";

interface FullScreenLayoutProps {
  children: ReactNode;
}

export const FullScreenLayout = ({ children }: FullScreenLayoutProps) => {
  const location = useLocation();
  const isEntryFullscreenPage = isEntryFullscreenPath(location.pathname);
  const isFillHeightWorkspace = isFillHeightShellPath(location.pathname);
  const showDesktopChrome = useShowDesktopChrome();
  const forceDesktopView = useForceDesktopView();
  const sharedShell = useSharedAppShell();
  const inTabCachePane = useTabCacheLayout();
  const isMobileShell = !showDesktopChrome && !isEntryFullscreenPage;

  useEffect(() => {
    if (isEntryFullscreenPage) initUIScale();
  }, [isEntryFullscreenPage]);

  // Bill screens (Sale Bill, …) draw without the fade + 10px slide-up: on a heavy bill it read
  // as the whole page flickering and jumping on open (Dec 2026). Other pages keep it.
  if (sharedShell) {
    return (
      <main
        className={cn(
          isEntryFullscreenPage
            ? entryPageLayoutMainClass
            : isFillHeightWorkspace
              ? cn(
                  "flex flex-1 flex-col min-h-0 min-w-0 overflow-hidden",
                  !inTabCachePane && "animate-fade-in",
                )
              : cn(
                  "flex flex-1 flex-col min-h-0 min-w-0 overflow-y-auto tab-scroll-stable p-3 sm:p-4 pb-14",
                  !inTabCachePane && "animate-fade-in",
                ),
          inTabCachePane && "data-tab-scroll",
        )}
      >
        {children}
      </main>
    );
  }

  const hideBillingChrome = isNoSidebarEntryPath(location.pathname);
  const hideTopChrome = isHideGlobalHeaderPath(location.pathname);
  const showSidebar = showDesktopChrome && !hideBillingChrome;
  const showHeader = showDesktopChrome && !hideBillingChrome && !hideTopChrome;
  const showWindowTabsBar = showDesktopChrome && !hideBillingChrome && !hideTopChrome;

  return (
    <ChatProvider>
      <DashboardToolbarProvider>
        <MobileScanProvider>
          <SidebarProvider
            defaultOpen={readSidebarLockedOpen()}
            className={
              isEntryFullscreenPage
                ? "min-h-0 h-full max-h-full overflow-hidden"
                : undefined
            }
          >
            <OfflineIndicator />

            <div
              className={
                isEntryFullscreenPage
                  ? "flex h-full min-h-0 max-h-full w-full flex-1 overflow-hidden bg-background"
                  : isMobileShell
                    ? mobileShellOuterClass
                    : "flex min-h-screen w-full bg-background"
              }
            >
              {showSidebar && <AppSidebar />}
              {showSidebar && <SidebarExpandStrip />}
              <SidebarInset
                className={
                  isEntryFullscreenPage || isMobileShell
                    ? mobileShellInsetClass
                    : "flex flex-col flex-1 min-w-0"
                }
              >
                {showHeader && (
                  <>
                    <Header />
                    <div className={cn("px-3 pt-2", !forceDesktopView && "lg:hidden")}>
                      <DesktopViewToggle variant="banner" />
                    </div>
                  </>
                )}
                {showWindowTabsBar && <WindowTabsBar />}
                {!showDesktopChrome && !isEntryFullscreenPage && <MobileAppHeader />}
                <main
                  className={
                    isEntryFullscreenPage
                      ? entryPageLayoutMainClass
                      : isFillHeightWorkspace
                        ? cn(
                            "flex flex-1 flex-col min-h-0 min-w-0",
                            // Phone: a page with no scroll box of its own scrolls here.
                            showDesktopChrome ? "overflow-hidden" : mobileMainOverflowClass,
                            !inTabCachePane && "animate-fade-in",
                          )
                        : cn(
                            showDesktopChrome ? mobileMainContentClass : mobileMainContentScrollClass,
                            !inTabCachePane && "animate-fade-in",
                          )
                  }
                >
                  {children}
                </main>
                {!isEntryFullscreenPage && showDesktopChrome && <StatusBar />}
              </SidebarInset>
            </div>

            {!showDesktopChrome && <OwnerBottomNav />}
            <IdleMount>
              <PwaInstallBanner />
            </IdleMount>

            <WhatsAppMessageNotifier />
            <ShopChatHost />
            <StorefrontEnquiryNotifier />
            <CustomerReviewNotifier />
            <OrgMoneyRealtimeInvalidation />
            <LiveStockRefresh />
            <IdleMount>
              <div className="hidden lg:contents">
                <LazyFloatingChatButton />
              </div>
            </IdleMount>
            <DesktopViewEscapeHatch />
          </SidebarProvider>
        </MobileScanProvider>
      </DashboardToolbarProvider>
    </ChatProvider>
  );
};
