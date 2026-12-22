/**
 * The Sale Return being typed, kept in this browser tab while the user goes to another window
 * (Sale Bill, Purchase Bill tabs on top of the bill screens) and comes back. New returns only;
 * removed when the return is saved or cancelled. Session storage: closing the browser tab drops it.
 */
export interface SaleReturnKeepCopy<Item = unknown, SaleItem = unknown> {
  savedAt: number;
  /** IST day the copy was written: the return date is put back only on that same day. */
  keptOnDay: string;
  customer: { id: string; customer_name: string; phone: string | null } | null;
  returnDate: string;
  originalSaleNumber: string;
  notes: string;
  taxType: "exclusive" | "inclusive";
  returnItems: Item[];
  /** Hand-typed non-stock lines (scheme, payment discount, old product). */
  manualLines?: unknown[];
  originalSaleId: string;
  linkedSaleFlatDiscount: number;
  linkedSaleRoundOff: number;
  saleItems: SaleItem[];
  saleLoaded: boolean;
  selectedSaleItemIds: string[];
}

const KEY_PREFIX = "ezzy-sale-return-keep:";

export function saleReturnKeepKey(orgId: string): string {
  return `${KEY_PREFIX}${orgId}`;
}

/** Anything worth keeping? An empty screen is not kept. */
export function hasSaleReturnWork(c: Pick<SaleReturnKeepCopy, "customer" | "originalSaleNumber" | "notes" | "returnItems" | "saleItems" | "manualLines">): boolean {
  return (
    c.returnItems.length > 0 ||
    (Array.isArray(c.manualLines) && c.manualLines.length > 0) ||
    c.saleItems.length > 0 ||
    !!c.customer ||
    c.originalSaleNumber.trim() !== "" ||
    c.notes.trim() !== ""
  );
}

export function readSaleReturnKeepCopy(orgId: string | undefined | null): SaleReturnKeepCopy | null {
  if (!orgId) return null;
  try {
    const raw = sessionStorage.getItem(saleReturnKeepKey(orgId));
    if (!raw) return null;
    const c = JSON.parse(raw) as SaleReturnKeepCopy;
    if (!c || typeof c !== "object" || !Array.isArray(c.returnItems)) return null;
    return {
      ...c,
      saleItems: Array.isArray(c.saleItems) ? c.saleItems : [],
      selectedSaleItemIds: Array.isArray(c.selectedSaleItemIds) ? c.selectedSaleItemIds : [],
      originalSaleNumber: c.originalSaleNumber ?? "",
      notes: c.notes ?? "",
    };
  } catch {
    return null;
  }
}

export function writeSaleReturnKeepCopy(orgId: string | undefined | null, c: SaleReturnKeepCopy): void {
  if (!orgId) return;
  try {
    if (!hasSaleReturnWork(c)) {
      sessionStorage.removeItem(saleReturnKeepKey(orgId));
      return;
    }
    sessionStorage.setItem(saleReturnKeepKey(orgId), JSON.stringify(c));
  } catch {
    // Storage full or blocked: the return simply is not kept.
  }
}

export function clearSaleReturnKeepCopy(orgId: string | undefined | null): void {
  if (!orgId) return;
  try {
    sessionStorage.removeItem(saleReturnKeepKey(orgId));
  } catch {
    // ignore
  }
}
