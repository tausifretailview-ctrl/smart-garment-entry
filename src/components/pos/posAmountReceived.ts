export type PosAmountReceivedMethod = "cash" | "upi" | "card";

/** Settings → POS "Ask amount received (show return)". Default off. */
export function isPosAskAmountReceived(saleSettings: unknown): boolean {
  return (saleSettings as { pos_ask_amount_received?: boolean } | null | undefined)?.pos_ask_amount_received === true;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Typed text → rupees; blank means "exact amount" (the bill amount). */
export function parsePosAmountReceived(text: string, due: number): number {
  const clean = String(text ?? "").replace(/[^\d.]/g, "");
  if (clean === "" || clean === ".") return round2(due);
  const n = Number(clean);
  return Number.isFinite(n) ? round2(n) : 0;
}

export type PosAmountReceivedCheck =
  | { ok: true; returnAmount: number }
  | { ok: false; reason: "short"; short: number }
  | { ok: false; reason: "over_non_cash"; extra: number };

/**
 * Cash: anything at or above the bill is fine; the difference is returned to the customer.
 * UPI / Card: the amount must match the bill (part payments go through Mix Pay).
 */
export function checkPosAmountReceived(
  method: PosAmountReceivedMethod,
  due: number,
  received: number,
): PosAmountReceivedCheck {
  const diff = round2(received - due);
  if (diff < -0.005) return { ok: false, reason: "short", short: round2(-diff) };
  if (method !== "cash" && diff > 0.005) return { ok: false, reason: "over_non_cash", extra: diff };
  return { ok: true, returnAmount: method === "cash" ? Math.max(0, diff) : 0 };
}

/** Quick cash buttons: the next round 100 / 500 / 2000 above the bill (no duplicates, never the exact bill). */
export function posQuickCashAmounts(due: number): number[] {
  const out: number[] = [];
  for (const step of [100, 500, 2000]) {
    const v = Math.ceil((due + 0.005) / step) * step;
    if (v > due + 0.005 && !out.includes(v)) out.push(v);
  }
  return out;
}
