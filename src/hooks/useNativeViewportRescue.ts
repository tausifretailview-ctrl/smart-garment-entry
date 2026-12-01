import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Keyboard } from "@capacitor/keyboard";
import { shouldRescueViewport, type ViewportReading } from "@/lib/nativeViewportRescue";

/** Wait this long after the app is back in front before measuring the page. */
const SETTLE_MS = 600;
/** Longest the rescue waits for the keyboard to open before closing it again. */
const KEYBOARD_WAIT_MS = 1_200;

function isEditable(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

function readViewport(): ViewportReading {
  return {
    innerHeight: window.innerHeight,
    screenHeight: window.screen?.height ?? 0,
    editableFocused: isEditable(document.activeElement),
  };
}

/**
 * Android app only (src/lib/nativeViewportRescue.ts): closes the keyboard when the app goes
 * to the background, and gives a half-height page its full height back when the app returns.
 * Mount once (NativeAppBridge).
 */
export function useNativeViewportRescue(): void {
  useEffect(() => {
    let android = false;
    try {
      android = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
    } catch {
      android = false;
    }
    if (!android) return;

    let disposed = false;
    let settleTimer = 0;
    let rescuing = false;
    /** A short height a rescue left unchanged: a real one (split screen). */
    let acceptedHeight: number | null = null;
    const subs: Array<{ remove: () => Promise<void> }> = [];

    const closeKeyboard = () => {
      const el = document.activeElement;
      if (isEditable(el)) (el as HTMLElement).blur();
      void Keyboard.hide().catch(() => {});
    };

    const rescue = async () => {
      if (rescuing || disposed) return;
      rescuing = true;
      const before = window.innerHeight;
      // The keyboard opens only for a box with the cursor: a 1px box, taken out again below.
      const box = document.createElement("input");
      box.setAttribute("aria-hidden", "true");
      box.tabIndex = -1;
      box.style.cssText =
        "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;border:0;padding:0;font-size:16px;pointer-events:none";
      document.body.appendChild(box);
      let shown: { remove: () => Promise<void> } | undefined;
      try {
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, KEYBOARD_WAIT_MS);
          void Keyboard.addListener("keyboardDidShow", () => {
            window.clearTimeout(timer);
            resolve();
          }).then((s) => {
            shown = s;
          });
          box.focus({ preventScroll: true });
          void Keyboard.show().catch(() => {});
        });
      } finally {
        box.blur();
        await Keyboard.hide().catch(() => {});
        void shown?.remove();
        box.remove();
        window.setTimeout(() => {
          // Unchanged: this height is real; do not open the keyboard again for it.
          acceptedHeight = Math.abs(window.innerHeight - before) <= 8 ? window.innerHeight : null;
          rescuing = false;
        }, SETTLE_MS);
      }
    };

    const onFront = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        if (disposed || document.visibilityState !== "visible") return;
        if (shouldRescueViewport(readViewport(), acceptedHeight)) void rescue();
      }, SETTLE_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") closeKeyboard();
      else onFront();
    };

    document.addEventListener("visibilitychange", onVisibility);
    void App.addListener("pause", closeKeyboard).then((s) => (disposed ? void s.remove() : subs.push(s)));
    void App.addListener("resume", onFront).then((s) => (disposed ? void s.remove() : subs.push(s)));
    // An app that starts already stuck (killed in the background and reopened).
    onFront();

    return () => {
      disposed = true;
      window.clearTimeout(settleTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      subs.forEach((s) => void s.remove());
    };
  }, []);
}
