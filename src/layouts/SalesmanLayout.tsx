import { Suspense, useState, useEffect, useMemo } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useOrganization } from "@/contexts/OrganizationContext";
import {
  fetchOrgLedgerCustomersReference,
} from "@/hooks/useOrgLedgerReferenceData";
import {
  fetchSalesmanCustomerListCore,
  SALESMAN_CUSTOMER_LIST_QUERY_KEY,
} from "@/utils/salesmanCustomerList";
import { STALE_FREQUENT } from "@/lib/queryStaleTimes";
import { Home, Users, ListOrdered, LogOut, Download, AlertCircle, Package, BookOpen, Plus, X, MapPin, ChevronDown, Store } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { useInstallPrompt, triggerPwaInstall, isIOSDevice } from "@/hooks/useInstallPrompt";
import { useFieldSalesAccess } from "@/hooks/useFieldSalesAccess";
import { useFieldSalesManifest } from "@/hooks/useFieldSalesManifest";
import { useFieldSalesShops } from "@/hooks/useFieldSalesShops";
import { FieldSalesShopSwitcher } from "@/components/salesman/FieldSalesShopSwitcher";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SizeStockDialog } from "@/components/SizeStockDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FIELD_SALES_SAFE_BOTTOM, FIELD_SALES_SAFE_TOP, useFieldSalesShell } from "@/hooks/useFieldSalesShell";
import { refreshOrgSettingsCache, useSettings } from "@/hooks/useSettings";
import { useFieldSalesDeviceGate } from "@/hooks/useFieldSalesDeviceGate";
import { useSalesmanLocationTracker } from "@/hooks/useSalesmanLocationTracker";
import { formatHhmm, resolveTrackingWindow, DEFAULT_TRACKING_END, DEFAULT_TRACKING_START } from "@/lib/salesmanTracking";
import { PlannerMorningAlert } from "@/components/planner/PlannerMorningAlert";
import { FieldTaskReminders } from "@/components/salesman/FieldTaskReminders";
import { FieldOrderStatusAlerts } from "@/components/salesman/FieldOrderStatusAlerts";
import { shopDisplayName } from "@/lib/shopShortName";
import { FieldSalesLoading } from "@/components/OutletLoadFallback";
import { warmFieldSalesPages } from "@/lib/fieldSalesWarm";
import { OrgMoneyRealtimeInvalidation } from "@/hooks/useOrgMoneyRealtimeInvalidation";
import { LiveStockRefresh } from "@/hooks/useLiveStockRefresh";
import { useFieldSalesLiveRefresh } from "@/hooks/useFieldSalesLiveRefresh";

const LOADING_TIMEOUT = 8000; // 8 seconds max wait
const INSTALL_BANNER_DISMISSED_KEY = "ezzy-field-sales-install-banner-dismissed";

function readBannerDismissed(): boolean {
  try {
    return localStorage.getItem(INSTALL_BANNER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function manualInstallSteps(): string {
  if (isIOSDevice()) {
    return "To install Field Sales: tap the Share button in Safari, then 'Add to Home Screen'.";
  }
  return "To install Field Sales: open the browser menu (⋮) and tap 'Add to Home screen' or 'Install app'. If you use 'Desktop site', turn it off first.";
}

const SalesmanLayout = () => {
  const { getOrgPath } = useOrgNavigation();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const { signOut, user } = useAuth();
  const { isInstalled } = useInstallPrompt();
  const { hasAccess, employeeName, employeeId, isLoading, loadFailed, retry: retryAccess } = useFieldSalesAccess();
  const { isOnline, pendingActions, isSyncing } = useOfflineSync();
  const [sizeStockOpen, setSizeStockOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  // A salesman of two or more shops (one owner) switches shop here and books there.
  const fieldSalesShops = useFieldSalesShops();
  const [shopSwitcherOpen, setShopSwitcherOpen] = useState(false);
  useFieldSalesShell();
  // Back in front after a while: the screen on show reloads (orders, balances, stock).
  useFieldSalesLiveRefresh(hasAccess);
  // Live location during the shop's work hours (Settings > Sale > Salesman live location).
  const { data: settingsData } = useSettings();
  const saleSettings = (settingsData as { sale_settings?: Record<string, unknown> } | null)?.sale_settings;
  const trackingWindow = useMemo(() => resolveTrackingWindow(saleSettings), [saleSettings]);
  const trackingHours = (saleSettings?.salesman_tracking ?? {}) as { start?: string; end?: string };
  // One phone per salesman login (SQL 116): another phone with the same login is stopped here
  // and sends no location.
  const deviceGate = useFieldSalesDeviceGate({
    organizationId: currentOrganization?.id,
    userId: user?.id,
    enabled: hasAccess,
  });
  const liveLocation = useSalesmanLocationTracker({
    organizationId: currentOrganization?.id,
    userId: user?.id,
    // Extra devices of the login (SQL 243, "Phones allowed") send no location: only the main phone.
    isSalesman: hasAccess && !deviceGate.extra && (deviceGate.state === "ok" || deviceGate.state === "not_checked"),
    window: trackingWindow,
    deviceId: deviceGate.state === "ok" && !deviceGate.extra ? deviceGate.deviceId : null,
  });
  const trackingFrom = formatHhmm(trackingHours.start || DEFAULT_TRACKING_START);
  const trackingTo = formatHhmm(trackingHours.end || DEFAULT_TRACKING_END);
  const locationStatusText =
    liveLocation.status === "on"
      ? "Location on (work hours)"
      : // "Finding you…" is not shown (Tausif, Dec 2026): the line appears once the location is on.
        liveLocation.status === "outside-hours"
          ? `Location from ${trackingFrom} to ${trackingTo}`
          : liveLocation.status === "denied"
            ? // Android: "Approximate" alone also counts as not allowed (precise location is needed).
              "Location not allowed: tap, allow Precise location"
            : liveLocation.status === "gps-off"
              ? "Location is off: turn on Location (GPS)"
            : liveLocation.status === "unavailable"
              ? "Location not available on this phone"
              : null;
  // The app stays open for days on a salesman's phone: read the shop's settings again when it
  // comes back to the front (and every 10 minutes while in front), so a switch turned on in
  // Settings (live location, etc.) reaches the phone without a restart.
  useEffect(() => {
    const orgId = currentOrganization?.id;
    if (!orgId) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void refreshOrgSettingsCache(queryClient, orgId);
    };
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 10 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(timer);
    };
  }, [currentOrganization?.id, queryClient]);
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  // Dashboard "Install App" opens /salesman?install=1 — always show the banner then.
  const installRequested = new URLSearchParams(location.search).get("install") === "1";
  const [bannerDismissed, setBannerDismissed] = useState(() => readBannerDismissed());
  const showInstallBanner = !isInstalled && (installRequested || !bannerDismissed);

  // Safety timeout to prevent infinite loading on slow mobile data (the access check, then the
  // one-phone check: either one can hang on a weak signal).
  const checkingPhone = hasAccess && deviceGate.state === "checking" && isOnline;
  const stillChecking = isLoading || checkingPhone;
  useEffect(() => {
    if (!stillChecking) {
      setLoadingTimedOut(false);
      return;
    }
    const timer = setTimeout(() => {
      console.warn("Field Sales: Loading timed out after", LOADING_TIMEOUT, "ms");
      setLoadingTimedOut(true);
    }, LOADING_TIMEOUT);
    return () => clearTimeout(timer);
  }, [stillChecking]);

  // The app's own screens download in the background once the salesman is in.
  useEffect(() => {
    if (!hasAccess) return;
    return warmFieldSalesPages();
  }, [hasAccess]);

  // Warm customer list caches while salesman uses Home / Orders (faster Customers tab open).
  useEffect(() => {
    const orgId = currentOrganization?.id;
    if (!orgId || !hasAccess) return;

    const warm = () => {
      void fetchOrgLedgerCustomersReference(orgId, queryClient);
      void queryClient.prefetchQuery({
        queryKey: [SALESMAN_CUSTOMER_LIST_QUERY_KEY, orgId],
        queryFn: () => fetchSalesmanCustomerListCore(orgId, queryClient),
        staleTime: STALE_FREQUENT,
      });
    };

    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(warm, { timeout: 2500 });
      return () => cancelIdleCallback(id);
    }
    const timer = window.setTimeout(warm, 400);
    return () => window.clearTimeout(timer);
  }, [currentOrganization?.id, hasAccess, queryClient]);

  // Install = this shop's Field Sales app (opens /{org}/salesman), never the owner app.
  useFieldSalesManifest(currentOrganization?.slug, currentOrganization?.name);

  // Theme for Field Sales PWA
  useEffect(() => {
    // Update theme-color meta tag to orange
    const themeColor = document.querySelector('meta[name="theme-color"]');
    const originalThemeColor = themeColor?.getAttribute('content');
    if (themeColor) {
      themeColor.setAttribute('content', '#F97316');
    }

    return () => {
      // Restore original values when leaving Field Sales
      if (themeColor && originalThemeColor) {
        themeColor.setAttribute('content', originalThemeColor);
      }
    };
  }, []);

  const navItems = [
    { icon: Home, label: "Home", path: "/salesman", primary: false },
    { icon: Users, label: "Customers", path: "/salesman/customers", primary: false },
    { icon: Plus, label: "New Order", path: "/salesman/order/new", primary: true },
    { icon: ListOrdered, label: "Orders", path: "/salesman/orders", primary: false },
    { icon: BookOpen, label: "Outstanding", path: "/salesman/outstanding", primary: false },
  ];

  // Order booking is a full-screen flow with its own header and Save bar.
  // An order's own page is the same: back arrow on top, Print / Share at the bottom.
  // The catalogue is the same: back arrow on top, PDF / WhatsApp at the bottom.
  // Product photos too: back arrow on top, the whole screen for the photo cards.
  // Purchase too: back arrow on top, Save bill at the bottom.
  // A customer's bill too: back arrow on top, the bill with Print / Download PDF.
  const immersive =
    location.pathname.startsWith(getOrgPath("/salesman/order/")) ||
    location.pathname.startsWith(getOrgPath("/salesman/catalogue")) ||
    location.pathname.startsWith(getOrgPath("/salesman/photos")) ||
    location.pathname.startsWith(getOrgPath("/salesman/purchase")) ||
    location.pathname.startsWith(getOrgPath("/salesman/invoice/"));
  const isHome = location.pathname === getOrgPath("/salesman");
  const initials = (employeeName || "FS")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("");

  const isActive = (path: string) => {
    const fullPath = getOrgPath(path);
    // Home is active only on the home screen, not on every /salesman/... page.
    if (path === "/salesman") return location.pathname === fullPath;
    // A customer's account belongs to Customers, an order's page to Orders.
    if (path === "/salesman/customers") return location.pathname.startsWith(getOrgPath("/salesman/customer"));
    if (path === "/salesman/orders") return location.pathname.startsWith(getOrgPath("/salesman/order"));
    return location.pathname === fullPath || location.pathname.startsWith(fullPath + "/");
  };

  // Bottom-bar tabs do not pile up Back steps (as in the owner app): Home → a tab adds one
  // step; tab → tab replaces it, so Back from any tab returns Home; the Home tab steps back
  // to that Home instead of adding another one.
  const goTab = (path: string) => {
    const homePath = getOrgPath("/salesman");
    const fromHome = location.pathname === homePath;
    const cameFromHome = (location.state as { ezzyFromHome?: boolean } | null)?.ezzyFromHome === true;
    if (path === "/salesman") {
      if (fromHome) return;
      if (cameFromHome) {
        navigate(-1);
        return;
      }
      navigate(homePath);
      return;
    }
    if (fromHome) {
      navigate(getOrgPath(path), { state: { ezzyFromHome: true } });
      return;
    }
    const onTabRoot =
      navItems.some((t) => !t.primary && t.path !== "/salesman" && location.pathname === getOrgPath(t.path)) && !location.search;
    if (onTabRoot && location.pathname === getOrgPath(path)) return;
    navigate(getOrgPath(path), onTabRoot ? { replace: true, state: { ezzyFromHome: cameFromHome } } : undefined);
  };

  const handleInstall = async () => {
    if (isInstalled) {
      toast.info("Field Sales app is already installed!");
      return;
    }

    // Uses the deferred Chrome prompt when there is one; otherwise explain the
    // browser-menu route (Chrome often withholds the prompt, e.g. in Desktop site mode).
    const outcome = await triggerPwaInstall();
    if (outcome === "accepted") {
      toast.success("Field Sales app installed successfully!");
      dismissInstallBanner();
    } else if (outcome === "unavailable") {
      toast.info(manualInstallSteps(), { duration: 9000 });
    }
  };

  const dismissInstallBanner = () => {
    setBannerDismissed(true);
    try {
      localStorage.setItem(INSTALL_BANNER_DISMISSED_KEY, "1");
    } catch {
      /* ignore */
    }
    if (installRequested) {
      const params = new URLSearchParams(location.search);
      params.delete("install");
      const search = params.toString();
      navigate(`${location.pathname}${search ? `?${search}` : ""}`, { replace: true });
    }
  };

  // Show loading state with orange spinner (with timeout fallback)
  if (stillChecking && !loadingTimedOut) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500 mx-auto"></div>
          <p className="mt-4 text-muted-foreground">Checking access...</p>
          {!isOnline && (
            <p className="mt-2 text-xs text-amber-500">You appear to be offline...</p>
          )}
        </div>
      </div>
    );
  }

  // If loading timed out, show retry option instead of infinite spinner
  if (stillChecking && loadingTimedOut) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="max-w-md w-full border-orange-500/20">
          <CardHeader className="text-center">
            <div className="mx-auto w-12 h-12 bg-orange-500/10 rounded-full flex items-center justify-center mb-4">
              <AlertCircle className="h-6 w-6 text-orange-500" />
            </div>
            <CardTitle className="text-lg">Slow Connection</CardTitle>
          </CardHeader>
          <CardContent className="text-center space-y-4">
            <p className="text-sm text-muted-foreground">
              Unable to verify access. Please check your internet connection and try again.
            </p>
            <div className="flex flex-col gap-2">
              <Button
                onClick={() => window.location.reload()}
                className="bg-orange-700 hover:bg-orange-800 text-white"
              >
                Retry
              </Button>
              <Button variant="outline" onClick={() => signOut()}>
                <LogOut className="h-4 w-4 mr-2" />
                Logout
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Another phone already uses this salesman login.
  if (hasAccess && deviceGate.state === "other_device") {
    const bound = deviceGate.claim?.status === "other_device" ? deviceGate.claim : null;
    const since = bound?.boundAt ? new Date(bound.boundAt) : null;
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4" data-testid="fs-other-phone">
        <Card className="max-w-md w-full border-orange-500/20">
          <CardHeader className="text-center">
            <div className="mx-auto w-12 h-12 bg-orange-500/10 rounded-full flex items-center justify-center mb-4">
              <AlertCircle className="h-6 w-6 text-orange-500" />
            </div>
            <CardTitle className="text-xl">Login used on another phone</CardTitle>
          </CardHeader>
          <CardContent className="text-center space-y-4">
            <p className="text-muted-foreground">
              {employeeName ? `${employeeName}'s` : "This salesman's"} login works only on his own phone
              {bound?.deviceLabel ? ` (${bound.deviceLabel}` : ""}
              {bound?.deviceLabel && since && !Number.isNaN(since.getTime())
                ? `, since ${since.toLocaleDateString("en-IN", { day: "2-digit", month: "short" })})`
                : bound?.deviceLabel
                  ? ")"
                  : ""}
              , so his location is tracked correctly.
            </p>
            <p className="text-sm text-muted-foreground">
              Owner: use your own login to see orders and purchases. If the salesman has a new phone, open Salesman
              Locations and press Reset phone, then open the app on the new phone.
            </p>
            <p className="text-sm text-muted-foreground" data-testid="fs-other-phone-more">
              {bound?.maxDevices && bound.maxDevices > 1
                ? `This login may be used on ${bound.maxDevices} devices and all are in use. `
                : ""}
              To use this login on an iPad or a second phone too, the owner raises Phones allowed in Employee Master.
            </p>
            <p className="text-sm text-muted-foreground" data-testid="fs-other-phone-reinstall">
              Reinstalled the app on this same phone? Ask the owner to press Reset phone once. From app version 1.6
              the phone is recognised after a reinstall.
            </p>
            <div className="flex flex-col gap-2">
              <Button
                onClick={() => void deviceGate.recheck()}
                disabled={deviceGate.isRechecking}
                className="bg-orange-700 hover:bg-orange-800 text-white"
              >
                {deviceGate.isRechecking ? "Checking…" : "Check again"}
              </Button>
              <Button variant="outline" onClick={() => signOut()}>
                <LogOut className="h-4 w-4 mr-2" />
                Logout
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // The access check could not reach the server: say so, never "Access Denied".
  if (!hasAccess && loadFailed) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4" data-testid="fs-access-offline">
        <Card className="max-w-md w-full border-orange-700/20">
          <CardHeader className="text-center">
            <div className="mx-auto w-12 h-12 bg-orange-700/10 rounded-full flex items-center justify-center mb-4">
              <AlertCircle className="h-6 w-6 text-orange-700" />
            </div>
            <CardTitle className="text-lg">No connection</CardTitle>
          </CardHeader>
          <CardContent className="text-center space-y-4">
            <p className="text-sm text-slate-600">
              Could not check your Field Sales login. Check the internet and try again.
            </p>
            <div className="flex flex-col gap-2">
              <Button onClick={retryAccess} className="bg-orange-700 hover:bg-orange-800 text-white">
                Retry
              </Button>
              <Button variant="outline" onClick={() => signOut()}>
                <LogOut className="h-4 w-4 mr-2" />
                Logout
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Show access denied if user doesn't have field sales access
  if (!hasAccess) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="max-w-md w-full border-orange-500/20">
          <CardHeader className="text-center">
            <div className="mx-auto w-12 h-12 bg-orange-500/10 rounded-full flex items-center justify-center mb-4">
              <AlertCircle className="h-6 w-6 text-orange-500" />
            </div>
            <CardTitle className="text-xl">Access Denied</CardTitle>
          </CardHeader>
          <CardContent className="text-center space-y-4">
            <p className="text-muted-foreground">
              You don't have access to the Field Sales app{currentOrganization?.name ? ` of ${shopDisplayName(currentOrganization)}` : ""}. Please contact your administrator to enable Field Sales access for your employee account.
            </p>
            <div className="flex flex-col gap-2">
              {fieldSalesShops.shops.length > 0 && (
                <div className="flex flex-col gap-2" data-testid="fs-no-access-shops">
                  <p className="text-sm font-medium text-slate-700">Your Field Sales shops:</p>
                  {fieldSalesShops.shops.map((shop) => (
                    <Button
                      key={shop.id}
                      onClick={() => fieldSalesShops.openShop(shop.id)}
                      className="bg-orange-700 hover:bg-orange-800 text-white"
                    >
                      <Store className="h-4 w-4 mr-2" />
                      Open {shopDisplayName(shop, shop.slug)}
                    </Button>
                  ))}
                </div>
              )}
              <Button variant="outline" onClick={() => signOut()} className="border-orange-500 text-orange-500 hover:bg-orange-500 hover:text-white">
                <LogOut className="h-4 w-4 mr-2" />
                Logout
              </Button>
              {window.history.length > 1 && (
                <Button variant="ghost" onClick={() => window.history.back()}>
                  Go Back
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-slate-50 text-slate-900" data-testid="field-sales-app">
      {/* Payments, bills and stock saved at the shop reach the screens on show. */}
      <OrgMoneyRealtimeInvalidation />
      <LiveStockRefresh />
      {/* Offline / sync strip */}
      {(!isOnline || pendingActions > 0) && (
        <div
          className={cn(
            "flex shrink-0 items-center justify-center gap-2 px-4 py-1.5 text-xs font-semibold text-white",
            !isOnline ? "bg-amber-500" : isSyncing ? "bg-blue-500" : "bg-orange-500",
          )}
          style={immersive ? { paddingTop: `calc(${FIELD_SALES_SAFE_TOP} + 6px)` } : undefined}
        >
          {!isOnline ? (
            <>
              <div className="h-2 w-2 animate-pulse rounded-full bg-white" />
              <span>Offline{pendingActions > 0 ? ` · ${pendingActions} waiting to sync` : ""}</span>
            </>
          ) : isSyncing ? (
            <>
              <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
              <span>Syncing {pendingActions} order{pendingActions !== 1 ? "s" : ""}…</span>
            </>
          ) : (
            <>
              <div className="h-2 w-2 rounded-full bg-white" />
              <span>{pendingActions} waiting to sync</span>
            </>
          )}
        </div>
      )}

      {/* App bar (hidden on full-screen flows, which have their own) */}
      {!immersive && (
        <header
          className="shrink-0 bg-gradient-to-r from-orange-700 to-orange-600 text-white shadow-sm"
          style={{ paddingTop: FIELD_SALES_SAFE_TOP }}
        >
          <div className="flex h-14 items-center gap-2.5 px-3">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-sm font-bold uppercase"
              aria-hidden
            >
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold leading-tight">{employeeName || "Field Sales"}</p>
              {fieldSalesShops.canSwitch ? (
                <button
                  type="button"
                  onClick={() => setShopSwitcherOpen(true)}
                  className="-mx-1 flex max-w-full items-center gap-0.5 rounded px-1 text-[11px] font-semibold leading-tight text-white active:bg-white/20"
                  aria-label="Switch shop"
                  data-testid="fs-switch-shop"
                >
                  <span className="truncate">
                    {currentOrganization?.name ? shopDisplayName(currentOrganization) : "Field Sales"}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                </button>
              ) : (
                <p className="truncate text-[11px] leading-tight text-white/80">
                  Field Sales{currentOrganization?.name ? ` · ${shopDisplayName(currentOrganization)}` : ""}
                </p>
              )}
              {locationStatusText ? (
                <p
                  className={cn(
                    "mt-0.5 flex items-center gap-1 text-[10px] font-semibold leading-tight",
                    liveLocation.status === "denied" || liveLocation.status === "gps-off" || liveLocation.status === "unavailable"
                      ? "text-yellow-200"
                      : "text-white",
                  )}
                  data-testid="field-sales-location-status"
                  role={liveLocation.status === "denied" ? "button" : undefined}
                  onClick={liveLocation.status === "denied" ? liveLocation.openSettings : undefined}
                >
                  <MapPin className="h-3 w-3" />
                  {locationStatusText}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setSizeStockOpen(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-white/20"
              aria-label="Size stock"
            >
              <Package className="h-5 w-5" />
            </button>
            {!isInstalled && (
              <button
                type="button"
                onClick={handleInstall}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-white/20"
                aria-label="Install app"
              >
                <Download className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmLogout(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-white/20"
              aria-label="Logout"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </header>
      )}

      {showInstallBanner && isHome && (
        <div className="flex shrink-0 items-center gap-2 border-b border-orange-100 bg-orange-50 px-3 py-2 text-[13px] text-orange-900">
          <Download className="h-4 w-4 shrink-0 text-orange-500" />
          <span className="min-w-0 flex-1 leading-tight">Install this app on your phone for one-tap access.</span>
          <button
            type="button"
            onClick={handleInstall}
            className="h-8 shrink-0 rounded-full bg-orange-700 px-3.5 text-xs font-semibold text-white active:bg-orange-800"
          >
            Install
          </button>
          <button
            type="button"
            onClick={dismissInstallBanner}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-orange-700 active:bg-orange-100"
            aria-label="Dismiss install banner"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <SizeStockDialog open={sizeStockOpen} onOpenChange={setSizeStockOpen} />
      {fieldSalesShops.canSwitch && (
        <FieldSalesShopSwitcher
          open={shopSwitcherOpen}
          onOpenChange={setShopSwitcherOpen}
          shops={fieldSalesShops.shops}
          currentShopId={currentOrganization?.id}
          onPick={fieldSalesShops.openShop}
        />
      )}
      {/* Calendar - Planner: the salesman's work for today, once a day. */}
      <PlannerMorningAlert variant="field" employeeId={employeeId} />
      <FieldTaskReminders employeeId={employeeId} />
      {/* A toast / phone alert when the shop accepts, holds, rejects, cancels or bills his order. */}
      <FieldOrderStatusAlerts />

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {/* A screen whose file is still downloading loads here: the header and the bottom bar
            stay (the whole app used to turn into the grey desktop loading page). */}
        <Suspense fallback={<FieldSalesLoading path={location.pathname.split("/").slice(2).join("/") || "salesman"} />}>
          <Outlet />
        </Suspense>
      </main>

      {/* Bottom navigation with the New Order button raised in the centre */}
      {!immersive && (
        <nav
          className="shrink-0 border-t border-slate-200 bg-white"
          style={{ paddingBottom: FIELD_SALES_SAFE_BOTTOM }}
          aria-label="Field Sales"
        >
          <div className="grid h-16 grid-cols-5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.path);
              if (item.primary) {
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => navigate(getOrgPath(item.path))}
                    className="flex min-w-0 flex-col items-center justify-end pb-1.5"
                    data-testid="fs-nav-new-order"
                  >
                    <span className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-orange-600 to-orange-700 text-white shadow-lg shadow-orange-500/40 ring-4 ring-slate-50 active:scale-95">
                      <Plus className="h-7 w-7" strokeWidth={2.5} />
                    </span>
                    <span className="mt-0.5 w-full truncate text-center text-[11px] font-semibold leading-tight text-orange-600">
                      {item.label}
                    </span>
                  </button>
                );
              }
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => goTab(item.path)}
                  aria-current={active ? "page" : undefined}
                  data-testid={`fs-tab-${item.label.toLowerCase()}`}
                  className={cn(
                    "flex min-w-0 flex-col items-center justify-center gap-0.5",
                    active ? "text-orange-600" : "text-slate-500",
                  )}
                >
                  <span className={cn("flex h-7 w-12 items-center justify-center rounded-full", active && "bg-orange-100")}>
                    <Icon className="h-5 w-5 shrink-0" strokeWidth={active ? 2.4 : 2} />
                  </span>
                  <span className={cn("w-full truncate text-center text-[11px] leading-tight tracking-tight", active ? "font-semibold" : "font-medium")}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <AlertDialog open={liveLocation.status === "needs-consent"}>
        <AlertDialogContent className="max-w-[340px] rounded-2xl" data-testid="field-sales-location-consent">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-orange-500" /> Location during work hours
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-left">
              <span className="block">
                Field Sales collects your location to show {currentOrganization?.name || "your shop"} your
                route and customer visits between <b>{trackingFrom}</b> and <b>{trackingTo}</b>,{" "}
                <b>even when the app is closed or not in use</b> (phone locked).
              </span>
              <span className="block">
                Nothing is collected outside these hours. While it is on, the phone shows a "sharing location"
                notification. Locations are kept for 7 days and are not shared with anyone else.
              </span>
              <span className="block rounded-md bg-orange-50 px-2 py-1.5 text-orange-900" data-testid="field-sales-location-keep-on">
                To keep it on all day: do not swipe the app away from recent apps, and in the phone's
                Settings → Apps → Field Sales → Battery choose <b>Unrestricted</b> (no battery saver).
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={liveLocation.decline}>Not today</AlertDialogCancel>
            <AlertDialogAction className="bg-orange-700 text-white hover:bg-orange-800" onClick={liveLocation.accept}>
              Allow
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmLogout} onOpenChange={setConfirmLogout}>
        <AlertDialogContent className="max-w-[320px] rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Log out of Field Sales?</AlertDialogTitle>
            <AlertDialogDescription>You will need your salesman login to open the app again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay</AlertDialogCancel>
            <AlertDialogAction className="bg-orange-500 hover:bg-orange-600" onClick={() => void signOut()}>
              Log out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default SalesmanLayout;
