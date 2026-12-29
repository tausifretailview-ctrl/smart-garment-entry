import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";
import { Keyboard, KeyboardResize } from "@capacitor/keyboard";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  currentRouterIndex,
  decideNativeBack,
  EXIT_CONFIRM_MS,
  isBackBlocked,
  backHomePath,
} from "@/lib/nativeBack";
import { closeTopOverlayForBack } from "@/lib/overlayBack";
import { isLocationSharingActive } from "@/lib/locationSharingActive";
import { DISPATCH_STATUS_BAR_COLOR, isDispatchNativeApp } from "@/lib/dispatchAppMode";
import { isLeadsNativeApp, LEADS_STATUS_BAR_COLOR } from "@/lib/leadsAppMode";
import { isWaAppMode, isWaNativeApp, WA_APP_STATUS_BAR_COLOR } from "@/lib/waAppMode";

const THEME_COLOR = "#1857A6";
/** Field Sales app bar starts at Tailwind orange-700; the status bar above it matches. */
export const FIELD_SALES_STATUS_BAR_COLOR = "#C2410C";

/** The Field Sales Android app (product flavour "fieldsales", app id "….fieldsales"), or its start link. */
export function isFieldSalesNativeApp(appId: string | undefined, search: string): boolean {
  if (appId && appId.endsWith(".fieldsales")) return true;
  return new URLSearchParams(search).get("app") === "fieldsales";
}

let nativeShellInitialized = false;

/**
 * One-time native shell setup (splash, status bar, keyboard). Safe to call before React mounts.
 */
export async function initNativeShell(): Promise<void> {
  if (!Capacitor.isNativePlatform() || nativeShellInitialized) return;
  nativeShellInitialized = true;

  try {
    let appId: string | undefined;
    try {
      appId = (await App.getInfo()).id;
    } catch {
      /* no app info: decide by the start link */
    }
    const fieldSales = isFieldSalesNativeApp(appId, typeof window !== "undefined" ? window.location.search : "");
    // White clock / battery icons: both apps have a dark-coloured bar at the top
    // (Style.Light meant dark icons on the blue / orange bar, hard to read).
    await StatusBar.setStyle({ style: Style.Dark });
    if (Capacitor.getPlatform() === "android") {
      const search = typeof window !== "undefined" ? window.location.search : "";
      const color = fieldSales
        ? FIELD_SALES_STATUS_BAR_COLOR
        : isDispatchNativeApp(appId, search)
          ? DISPATCH_STATUS_BAR_COLOR
          : isLeadsNativeApp(appId, search)
            ? LEADS_STATUS_BAR_COLOR
            : isWaNativeApp(appId, search)
              ? WA_APP_STATUS_BAR_COLOR
              : THEME_COLOR;
      await StatusBar.setBackgroundColor({ color });
    }
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch {
    // Status bar plugin may be unavailable on some WebViews
  }

  try {
    await Keyboard.setResizeMode({ mode: KeyboardResize.Body });
  } catch {
    // Keyboard plugin optional
  }

  try {
    // Hand off to HTML #splash-screen only after remote app JS has loaded.
    // With launchAutoHide:false the native splash stays up during network wait —
    // hiding here avoids a permanent blue splash once the web shell is alive.
    await SplashScreen.hide();
  } catch {
    // Splash may already be hidden
  }

  try {
    if (typeof navigator !== "undefined" && navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister()));
    }
    if (typeof caches !== "undefined") {
      const names = await caches.keys();
      await Promise.all(names.map((name) => caches.delete(name)));
    }
  } catch {
    // SW cleanup is best-effort — remote shell should not depend on a PWA cache.
  }
}

export function useIsNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * Android Back key, inside React Router (mount once). Order (src/lib/nativeBack.ts):
 * a saving bill holds Back; an open sheet or pop-up closes; on Home a first press asks
 * "Press Back again to exit"; otherwise one page back, or the shop's Home on the first page.
 */
export function useNativeBackButton(): void {
  const navigate = useNavigate();
  const location = useLocation();
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;
  const exitPromptAtRef = useRef(0);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    let remove: (() => void) | undefined;

    const onBack = () => {
      if (isBackBlocked()) return;
      if (closeTopOverlayForBack()) return;
      const pathname = pathRef.current;
      const since = exitPromptAtRef.current ? Date.now() - exitPromptAtRef.current : Infinity;
      const action = decideNativeBack({
        blocked: false,
        pathname,
        routerIndex: currentRouterIndex(),
        msSinceExitPrompt: since,
        insideOtherApp: /^\/[^/]+\/whatsapp-app\/?$/.test(pathname) && !isWaAppMode(),
      });
      if (action === "exit") {
        // Field Sales sharing location: closing the app would stop it; go to the background.
        if (isLocationSharingActive()) void App.minimizeApp().catch(() => App.exitApp());
        else void App.exitApp();
      } else if (action === "confirm-exit") {
        exitPromptAtRef.current = Date.now();
        toast(isLocationSharingActive() ? "Press Back again to leave (location stays on)" : "Press Back again to exit", {
          duration: EXIT_CONFIRM_MS,
        });
      } else if (action === "back") {
        navigate(-1);
      } else if (action === "home") {
        navigate(backHomePath(pathname), { replace: true });
      }
    };

    void App.addListener("backButton", onBack).then((listener) => {
      if (cancelled) void listener.remove();
      else remove = () => void listener.remove();
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [navigate]);
}

/**
 * Full native app hook: re-runs shell init when mounted (e.g. after hot reload).
 */
export function useNativeApp(): { isNative: boolean } {
  const isNative = Capacitor.isNativePlatform();

  useEffect(() => {
    if (isNative) {
      void initNativeShell();
    }
  }, [isNative]);

  useNativeBackButton();

  return { isNative };
}
