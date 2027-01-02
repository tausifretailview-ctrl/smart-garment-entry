import { toast, type ExternalToast } from "sonner";

/**
 * A toast that always goes away by itself after `ms`, also on phones.
 *
 * Sonner pauses its own close timer while the toast list is "expanded" (mouse over it) or
 * "interacting" (finger down). On a phone / Android app a tap or swipe on the toast fires a fake
 * mouse-enter with no mouse-leave afterwards (or a pointer-down with no pointer-up when the finger
 * scrolls), so the timer stays paused and the banner never goes away (Field Sales order alert,
 * Tausif 2 Jan 2027). Here sonner's timer is off and our own timer closes it.
 *
 * If the app is in the background when the time is up, it closes a few seconds after the
 * salesman comes back, so the alert is not lost unseen.
 */
export function showAutoClosingToast(
  message: string,
  options: Omit<ExternalToast, "duration"> = {},
  ms = 15_000,
): string | number {
  const id = toast(message, { ...options, duration: Number.POSITIVE_INFINITY });
  const close = () => toast.dismiss(id);
  setTimeout(() => {
    if (typeof document === "undefined" || !document.hidden) {
      close();
      return;
    }
    const onVisible = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", onVisible);
      setTimeout(close, 5_000);
    };
    document.addEventListener("visibilitychange", onVisible);
  }, ms);
  return id;
}
