/**
 * A bill screen (Sale Bill, Sale Return, POS…) still on "Loading bill screen…" after a reload
 * (Dec 2026): when the screen's file download stalls (no error, never finishes), the screen
 * waits on that same download and the splash stays. After AUTO_RELOAD_STUCK_MS the app reloads
 * itself once, at most once every AUTO_RELOAD_GAP_MS per screen, so a broken network cannot
 * start a reload loop.
 */
export const AUTO_RELOAD_STUCK_MS = 25_000;
export const AUTO_RELOAD_GAP_MS = 5 * 60_000;

const keyFor = (path: string) => `ezzy:stuck-auto-reload:${path.replace(/^\/+/, "")}`;

type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** True (and remembered) when this screen may reload itself now. */
export function claimStuckAutoReload(storage: StorageLike | null, path: string, now: number): boolean {
  if (!storage) return false;
  try {
    const last = Number(storage.getItem(keyFor(path)) || 0);
    if (last && now - last < AUTO_RELOAD_GAP_MS) return false;
    storage.setItem(keyFor(path), String(now));
    return true;
  } catch {
    return false;
  }
}
