import { Capacitor } from "@capacitor/core";

/**
 * Phone Back closes the open pop-up first (Dec 2026: Back left the page under an open
 * customer picker, payment sheet or bill detail).
 *
 * Every dialog, sheet, drawer and alert box adds one history step at the same address while
 * it is open (`useOverlayBackStep` in the ui components). The phone's Back key (and the
 * browser's) takes that step off, and the top pop-up is asked to close the way Esc closes it.
 * A pop-up that refuses Esc (a bill being saved) stays open and gets its step back, so Back
 * cannot slip out under it. A pop-up closed by its own buttons takes its step off again.
 *
 * Phones and small tablets only: the Windows app and desktop browsers keep Esc.
 */

type Entry = { token: string; el: () => HTMLElement | null; poppedByBack: boolean };

const STATE_KEY = "ezzyOverlay";
const stack: Entry[] = [];
let listening = false;
/** Our own history.back() is on its way; its popstate must not close anything. */
let ownBackPending = false;
let ownBackTimer = 0;
const afterOwnBack: Array<() => void> = [];
let seq = 0;

/** Steps that hold Back while a bill saves (`useBlockBackWhile`); not stale while listed. */
const guardTokens = new Set<string>();

function isElectron(): boolean {
  return (
    typeof window !== "undefined" &&
    !!(window as unknown as { electronAPI?: { isElectron?: boolean } }).electronAPI?.isElectron
  );
}

/** True on the Android app, and on phone and small-tablet browsers. */
export function overlayBackEnabled(): boolean {
  if (typeof window === "undefined" || isElectron()) return false;
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // not in the app
  }
  try {
    return window.matchMedia("(pointer: coarse)").matches && window.innerWidth < 900;
  } catch {
    return false;
  }
}

function currentToken(): string | undefined {
  try {
    const s = window.history.state as Record<string, unknown> | null;
    const t = s?.[STATE_KEY];
    return typeof t === "string" ? t : undefined;
  } catch {
    return undefined;
  }
}

function pushStep(token: string): void {
  try {
    // Keep the router's own fields (idx, key) so the router sees the same page.
    const prev = (window.history.state ?? {}) as Record<string, unknown>;
    window.history.pushState({ ...prev, [STATE_KEY]: token }, "");
  } catch {
    // history blocked: Back simply behaves as before
  }
}

function takeOwnStepOff(): void {
  ownBackPending = true;
  window.clearTimeout(ownBackTimer);
  // Safety: a back that never reports (page leaving) must not freeze later pushes.
  ownBackTimer = window.setTimeout(finishOwnBack, 600);
  try {
    window.history.back();
  } catch {
    finishOwnBack();
  }
}

function finishOwnBack(): void {
  ownBackPending = false;
  window.clearTimeout(ownBackTimer);
  const queued = afterOwnBack.splice(0);
  queued.forEach((run) => run());
}

function isOpen(el: HTMLElement | null): boolean {
  return !!el && el.isConnected && el.getAttribute("data-state") !== "closed";
}

function askToClose(el: HTMLElement | null): void {
  if (!el) return;
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
}

function onPopState(): void {
  if (ownBackPending) {
    finishOwnBack();
    return;
  }
  const landed = currentToken();
  // Back went past one or more pop-up steps: close those pop-ups, newest first.
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    if (top.token === landed) break;
    stack.pop();
    top.poppedByBack = true;
    const el = top.el();
    askToClose(el);
    // A pop-up that ignores Esc (saving, must answer) stays: give it its step back.
    window.setTimeout(() => {
      if (!isOpen(top.el())) return;
      top.poppedByBack = false;
      stack.push(top);
      pushStep(top.token);
    }, 120);
    break;
  }
  // Landed on the step of a pop-up that is already gone (it closed while another page
  // opened on top), or of a finished save: skip it so Back is never "dead".
  if (landed && !stack.some((e) => e.token === landed) && !guardTokens.has(landed)) {
    takeOwnStepOff();
  }
}

function ensureListener(): void {
  if (listening) return;
  listening = true;
  window.addEventListener("popstate", onPopState);
}

/**
 * Called when a pop-up opens; the returned function when it closes (unmounts).
 * `el` reads the pop-up's content element (Esc is sent to it on Back).
 */
export function registerOverlayBackStep(el: () => HTMLElement | null): () => void {
  if (!overlayBackEnabled()) return () => {};
  ensureListener();
  seq += 1;
  const entry: Entry = { token: `o${Date.now().toString(36)}${seq}`, el, poppedByBack: false };
  stack.push(entry);
  const push = () => {
    if (stack.includes(entry)) pushStep(entry.token);
  };
  if (ownBackPending) afterOwnBack.push(push);
  else push();

  return () => {
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
    if (entry.poppedByBack) return;
    // Closed by its own button: take its step off, only while that step is the current one
    // (a button that also opened another page leaves the step under the new page; Back
    // from there skips it, see onPopState).
    if (currentToken() === entry.token) takeOwnStepOff();
    else {
      const queuedPush = afterOwnBack.indexOf(push);
      if (queuedPush >= 0) afterOwnBack.splice(queuedPush, 1);
    }
  };
}

/**
 * Resolves once closing pop-ups have taken their history steps off (after their closing
 * animation), so a page change right after a pop-up's button leaves no step behind.
 */
export function overlaysClosed(maxMs = 1200): Promise<void> {
  return new Promise((resolve) => {
    const from = performance.now();
    const look = () => {
      if ((!ownBackPending && currentToken() === undefined) || performance.now() - from > maxMs) resolve();
      else window.setTimeout(look, 25);
    };
    look();
  });
}

/**
 * Android Back key: close the top pop-up if one is open. Returns true when Back was used up.
 * Pop-ups with a history step close through it; any other open dialog gets Esc.
 */
export function closeTopOverlayForBack(): boolean {
  if (stack.length > 0) {
    try {
      window.history.back();
    } catch {
      askToClose(stack[stack.length - 1].el());
    }
    return true;
  }
  if (typeof document === "undefined") return false;
  const open = document.querySelectorAll<HTMLElement>(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
  );
  const top = open[open.length - 1];
  if (!top) return false;
  askToClose(top);
  return true;
}

/**
 * A history step that holds Back while a bill saves: Back lands on the step under it and
 * `holdBack` puts it straight back. `release` takes the step off again when it is still the
 * current one (POS used to leave one extra step per saved bill, so leaving POS after ten
 * bills took eleven presses); otherwise the step is skipped when Back reaches it.
 */
export function pushBackGuardStep(): { holdBack: () => void; release: () => void } {
  ensureListener();
  seq += 1;
  const token = `g${Date.now().toString(36)}${seq}`;
  guardTokens.add(token);
  pushStep(token);
  return {
    holdBack: () => {
      if (guardTokens.has(token) && currentToken() !== token) pushStep(token);
    },
    release: () => {
      if (!guardTokens.delete(token)) return;
      if (currentToken() === token) takeOwnStepOff();
    },
  };
}

/** Test hook: how many pop-ups hold a history step. */
export function openOverlayStepCount(): number {
  return stack.length;
}
