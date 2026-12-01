import { useNativeApp } from "@/hooks/useNativeApp";
import { useNativeViewportRescue } from "@/hooks/useNativeViewportRescue";

/** Mount inside BrowserRouter to wire Capacitor back button, native shell and the half-screen rescue. */
export function NativeAppBridge() {
  useNativeApp();
  useNativeViewportRescue();
  return null;
}
