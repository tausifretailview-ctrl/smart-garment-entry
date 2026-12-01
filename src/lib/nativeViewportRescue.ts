/**
 * Android app: the screen came back at half height after the app was closed and reopened
 * (Field Sales, Dec 2026: the app filled the top half, grey below).
 *
 * Cause: with `Keyboard.resizeOnFullScreen` (capacitor.config.ts) the keyboard plugin shrinks
 * the page to the height above the keyboard when the keyboard opens, and gives the full height
 * back only when it sees the keyboard close. An app sent to the background with the keyboard
 * open never sees it close, so the page stays at the shrunk height until the app is killed; a
 * page reload does not help (the height is the native view's).
 *
 * Two steps, both from the web side so every installed app gets them without a new APK:
 *  1. Going to the background: take the cursor out of the box and close the keyboard, while
 *     the app can still see it close.
 *  2. Coming back: if the page is far shorter than the screen and nothing is being typed,
 *     open and close the keyboard once, which makes the plugin give the full height back.
 *     A height that stays the same after that is a real one (split screen) and is left alone.
 */

/** The page is "short" below this share of the screen's height (a keyboard leaves 50–65%). */
export const SHORT_VIEWPORT_RATIO = 0.8;

export type ViewportReading = {
  /** window.innerHeight */
  innerHeight: number;
  /** screen.height */
  screenHeight: number;
  /** A text box (or other editable) has the cursor: the keyboard may really be open. */
  editableFocused: boolean;
};

/** True when the page is stuck short: far below the screen's height with nothing being typed. */
export function isViewportStuckShort(v: ViewportReading): boolean {
  if (v.editableFocused) return false;
  if (!(v.innerHeight > 0) || !(v.screenHeight > 0)) return false;
  return v.innerHeight / v.screenHeight < SHORT_VIEWPORT_RATIO;
}

/**
 * Whether to run the rescue now. `acceptedHeight` is a short height a rescue already left
 * unchanged (split screen, pop-up window): no second try at that height.
 */
export function shouldRescueViewport(v: ViewportReading, acceptedHeight: number | null): boolean {
  if (!isViewportStuckShort(v)) return false;
  return acceptedHeight === null || Math.abs(v.innerHeight - acceptedHeight) > 8;
}
