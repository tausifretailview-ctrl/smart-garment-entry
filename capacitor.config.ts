import type { CapacitorConfig } from "@capacitor/cli";

const PRODUCTION_HOST = "https://app.inventoryshop.in";

/** Set when building a shop-specific APK, e.g. CAPACITOR_ORG_SLUG=ella-noor npm run build:android */
const bundledOrgSlug = (process.env.CAPACITOR_ORG_SLUG ?? process.env.VITE_BUNDLED_ORG_SLUG ?? "")
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9-]/g, "");

const serverUrl = bundledOrgSlug ? `${PRODUCTION_HOST}/${bundledOrgSlug}` : PRODUCTION_HOST;

/**
 * The one Supabase project the app talks to (storage links such as a shared PDF open inside the
 * app). Not every *.supabase.co host: the app's bridge to the phone (camera, files, location) must not be
 * handed to a page on anyone else's Supabase project.
 */
const SUPABASE_HOST = (() => {
  try {
    return new URL(process.env.VITE_SUPABASE_URL || "https://lkbbrqcsbhqjvsxiorvp.supabase.co").host;
  } catch {
    return "lkbbrqcsbhqjvsxiorvp.supabase.co";
  }
})();

const config: CapacitorConfig = {
  appId: "com.ezzyerp.app",
  appName: "EzzyERP",
  webDir: "dist",
  android: {
    allowMixedContent: false,
    // Field Sales live location (@capacitor-community/background-geolocation): without the
    // legacy bridge, location updates stop after about 5 minutes in the background.
    useLegacyBridge: true,
  },
  server: {
    androidScheme: "https",
    url: serverUrl,
    cleartext: false,
    allowNavigation: ["app.inventoryshop.in", SUPABASE_HOST],
    // Local asset shown if remote shell URL fails (no network / DNS).
    errorPath: "native-load-error.html",
  },
  plugins: {
    SplashScreen: {
      // Remote-shell APK loads https://app.inventoryshop.in — keep native splash until
      // JS calls SplashScreen.hide(). Auto-hide at 2s caused a white blank WebView on
      // slow/first install before the remote HTML arrived (EzzyERP 1.1.0 white screen).
      launchShowDuration: 0,
      launchAutoHide: false,
      backgroundColor: "#1857A6",
      androidSplashResourceName: "splash",
      showSpinner: true,
      androidSpinnerStyle: "large",
      spinnerColor: "#ffffff",
    },
    StatusBar: {
      style: "LIGHT",
      backgroundColor: "#1857A6",
    },
    Keyboard: {
      resize: "body",
      resizeOnFullScreen: true,
    },
  },
};

export default config;
