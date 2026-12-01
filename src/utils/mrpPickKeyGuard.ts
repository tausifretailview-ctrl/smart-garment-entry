/**
 * The MRP / price window in POS: which key presses may pick a price.
 *
 * The window takes the keyboard as soon as it opens (1–9 and Enter pick a price). A barcode
 * scanner types like a very fast keyboard, so the NEXT item scanned while the window was still
 * open picked a price by its digits ("8902345…" → price no. 8 or 2), and a scanner's trailing
 * Enter right after the window opened picked the first price. The bill then carried a price the
 * cashier never chose (Patel R Choice review, Nov 2026).
 *
 * Rules: keys that arrive faster than a person can type are a scan and pick nothing; nothing is
 * picked in the first moment after the window opens; a digit picks only if no other key follows it.
 */

/** Keys closer together than this come from a scanner, not a hand. */
export const SCANNER_KEY_GAP_MS = 50;
/** Nothing is picked this soon after the window opens (the scanner's own Enter, a double Enter). */
export const MRP_PICK_OPEN_GUARD_MS = 350;
/** A digit picks its price after this long, unless another key follows (a scan). */
export const MRP_DIGIT_PICK_DELAY_MS = 120;

export type MrpPickKeyVerdict =
  /** A person's key: act on it. */
  | "pass"
  /** Part of a scan: pick nothing, and drop a digit pick that is waiting. */
  | "scan"
  /** A pick key too soon after the window opened: pick nothing. */
  | "just-opened";

export function isMrpPickKey(key: string): boolean {
  return /^[1-9]$/.test(key) || key === "Enter" || key === " ";
}

export function createMrpPickKeyGuard(now: () => number = () => Date.now()) {
  let openedAt = 0;
  let lastKeyAt = Number.NEGATIVE_INFINITY;
  return {
    opened(): void {
      openedAt = now();
      lastKeyAt = Number.NEGATIVE_INFINITY;
    },
    /** Call for every key press in the price list. */
    key(key: string): MrpPickKeyVerdict {
      const at = now();
      const gap = at - lastKeyAt;
      lastKeyAt = at;
      if (gap < SCANNER_KEY_GAP_MS) return "scan";
      if (isMrpPickKey(key) && at - openedAt < MRP_PICK_OPEN_GUARD_MS) return "just-opened";
      return "pass";
    },
  };
}
