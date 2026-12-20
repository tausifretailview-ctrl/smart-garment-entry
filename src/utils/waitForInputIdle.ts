/**
 * Wait until the cashier has stopped typing / scanning / clicking for a moment.
 *
 * Heavy main-thread work after a POS save (the WhatsApp invoice PDF: html2canvas + jsPDF)
 * freezes the page while it runs. Running it straight after Save landed the freeze on the
 * next customer's first scans (lost IMEI digits, dead clicks). Waiting for a short quiet
 * gap moves it to a moment nobody is using the counter; `maxWaitMs` keeps a busy counter
 * from holding the WhatsApp bill back for long.
 */

let lastInputAt = 0;
let listening = false;

function noteInput(): void {
  lastInputAt = Date.now();
}

function ensureListening(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const opts: AddEventListenerOptions = { capture: true, passive: true };
  window.addEventListener("keydown", noteInput, opts);
  window.addEventListener("pointerdown", noteInput, opts);
  window.addEventListener("wheel", noteInput, opts);
  window.addEventListener("input", noteInput, opts);
}

/** Start tracking input early (call once on screens that will use waitForInputIdle). */
export function trackCounterInput(): void {
  ensureListening();
}

/** Last key / click / scroll time seen (ms since epoch), 0 if none yet. */
export function lastCounterInputAt(): number {
  return lastInputAt;
}

/** Pure helper (tested): how long to wait before the next idle check, or 0 when idle now. */
export function msUntilIdle(
  now: number,
  lastInput: number,
  startedAt: number,
  quietMs: number,
  maxWaitMs: number,
): number {
  if (now - startedAt >= maxWaitMs) return 0;
  const quietFor = now - lastInput;
  if (quietFor >= quietMs) return 0;
  return Math.min(quietMs - quietFor, maxWaitMs - (now - startedAt));
}

export async function waitForInputIdle(
  opts: { quietMs?: number; maxWaitMs?: number } = {},
): Promise<void> {
  if (typeof window === "undefined") return;
  ensureListening();
  const quietMs = opts.quietMs ?? 1200;
  const maxWaitMs = opts.maxWaitMs ?? 12000;
  const startedAt = Date.now();
  // A save button press / Enter just happened; count it as input.
  if (lastInputAt === 0) lastInputAt = startedAt;
  for (;;) {
    const wait = msUntilIdle(Date.now(), lastInputAt, startedAt, quietMs, maxWaitMs);
    if (wait <= 0) break;
    await new Promise((r) => setTimeout(r, Math.max(50, wait)));
  }
  // Then let the browser finish its own pending work (paint, print dialog setup).
  await new Promise<void>((resolve) => {
    const ric = (window as any).requestIdleCallback as
      | ((cb: () => void, o?: { timeout: number }) => number)
      | undefined;
    if (typeof ric === "function") ric(() => resolve(), { timeout: 1000 });
    else setTimeout(resolve, 0);
  });
}
