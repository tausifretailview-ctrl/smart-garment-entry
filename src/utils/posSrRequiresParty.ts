/**
 * Settings → POS "S/R needs customer, mobile or bill no." (default off).
 * When on, the POS Sale Return window (S/R, F5) saves a return only if it has one of:
 * a customer (picked, or the POS bill's customer name), a mobile number, or an original
 * sale bill found with Lookup.
 */
export type PosSrPartySettings = { pos_sr_require_party?: boolean } | null | undefined;

export function isPosSrPartyRequired(saleSettings: PosSrPartySettings): boolean {
  return saleSettings?.pos_sr_require_party === true;
}

const WALK_IN_NAMES = new Set(["walk-in customer", "walk in customer", "walk-in", "walkin", "walk in", "cash"]);

export function hasRealCustomerName(name: string | null | undefined): boolean {
  const n = (name ?? "").trim().toLowerCase();
  return n.length > 0 && !WALK_IN_NAMES.has(n);
}

/** A usable mobile: at least 10 digits (Indian 10-digit, or +country code numbers). */
export function hasUsableMobile(phone: string | null | undefined): boolean {
  return (phone ?? "").replace(/\D/g, "").length >= 10;
}

export type PosSrPartyInput = {
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  /** Original sale bill id loaded with Lookup in the S/R window. */
  originalSaleId?: string | null;
};

/** True when the setting is on and the return has none of customer / mobile / bill no. */
export function posSrNeedsParty(saleSettings: PosSrPartySettings, input: PosSrPartyInput): boolean {
  if (!isPosSrPartyRequired(saleSettings)) return false;
  if (input.customerId) return false;
  if (input.originalSaleId) return false;
  if (hasRealCustomerName(input.customerName)) return false;
  if (hasUsableMobile(input.customerPhone)) return false;
  return true;
}
