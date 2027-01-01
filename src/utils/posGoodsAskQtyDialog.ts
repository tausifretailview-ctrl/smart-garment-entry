/** Settings → POS → ask qty/discount before adding regular goods (search dropdown or barcode scan). */
export function isPosGoodsAskQtyDialogEnabled(
  saleSettings?: { pos_goods_ask_qty_dialog?: boolean | null } | null,
): boolean {
  return saleSettings?.pos_goods_ask_qty_dialog === true;
}

/** Pre-fill price for the goods qty dialog (respects MRP vs sale_price basis). */
export function resolveGoodsQtyDialogDefaultPrice(
  variant: { sale_price?: number | string | null; mrp?: number | string | null },
  grossBasis: "mrp" | "sale_price",
): number {
  const salePrice = parseFloat(String(variant.sale_price || 0)) || 0;
  const rawMrp = variant.mrp ? parseFloat(String(variant.mrp)) : 0;
  const mrp = rawMrp > 0 ? rawMrp : salePrice;
  if (grossBasis === "mrp") return mrp;
  return salePrice > 0 ? salePrice : mrp;
}

/** Settings → Sale → ask quantity before adding regular goods on the Sales Invoice. Default off. */
export function isSaleGoodsAskQtyDialogEnabled(
  saleSettings?: { sale_goods_ask_qty_dialog?: boolean | null } | null,
): boolean {
  return saleSettings?.sale_goods_ask_qty_dialog === true;
}

/**
 * Settings → Sale → "Ask size in the Qty window" (under "Ask quantity…"): a Size box after the
 * price, pre-filled with the barcode's size; what is typed prints in the bill's Size column.
 * Default off, so shops that only type a quantity keep one Enter less.
 */
export function isSaleGoodsAskSizeEnabled(
  saleSettings?: { sale_goods_ask_qty_dialog?: boolean | null; sale_goods_ask_qty_size?: boolean | null } | null,
): boolean {
  return isSaleGoodsAskQtyDialogEnabled(saleSettings) && saleSettings?.sale_goods_ask_qty_size === true;
}

/**
 * The Size box for a service product starts empty unless the service has a real size: a
 * service is usually saved with size "None" / "Free", which would otherwise print on the bill.
 */
export function serviceQtyDialogDefaultSize(size?: string | null): string {
  const s = String(size ?? "").trim();
  return !s || /^(none|free|free size|na|n\/a|-|—)$/i.test(s) ? "" : s;
}

/**
 * Sales Invoice goods Qty window → price for the line. Only a price the user changed is applied
 * (as sale price, MRP kept at least as high); unchanged keeps the normal price rules
 * (customer price memory, last purchase price, scheme discounts).
 */
export function saleGoodsQtyDialogOverride(
  enteredPrice: number,
  defaultPrice: number,
  masterMrp: number,
): { sale_price: number; mrp: number } | undefined {
  const entered = Number(enteredPrice) || 0;
  if (entered <= 0 || Math.abs(entered - (Number(defaultPrice) || 0)) < 0.005) return undefined;
  return { sale_price: entered, mrp: Math.max(entered, Number(masterMrp) || 0) };
}

/**
 * Settings → Sale → after a product is added on the Sales Invoice, put the cursor in its Qty
 * (ready to type); Enter sends it back to the search bar. Default off.
 */
export function isSaleFocusQtyAfterAddEnabled(
  saleSettings?: { sale_focus_qty_after_add?: boolean | null } | null,
): boolean {
  return saleSettings?.sale_focus_qty_after_add === true;
}

/**
 * Settings → Sale → "Default qty" under "Cursor to Qty after adding a product": the qty a newly
 * added product starts with (1, or 0 for shops that always type the quantity). Default 1.
 * Only whole numbers 0–999; anything else is 1.
 */
export function readSaleFocusQtyDefault(
  saleSettings?: { sale_focus_qty_default?: number | string | null } | null,
): number {
  const raw = saleSettings?.sale_focus_qty_default;
  if (raw == null || raw === "") return 1;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 999 ? n : 1;
}

/**
 * Settings → Sale → "Hide payment buttons": no Cash / UPI / Mix buttons (and no F1 / F2 / F3)
 * on the Sale Bill; Save Invoice saves it as credit (payment taken from Payments). Default off.
 */
export function isSalePaymentButtonsHidden(
  saleSettings?: { sale_hide_payment_buttons?: boolean | null } | null,
): boolean {
  return saleSettings?.sale_hide_payment_buttons === true;
}

/**
 * Settings → Sale → "Ask quantity on Sale Order": the same Qty window as the Sale Bill opens on
 * the Sale Order entry when a product is scanned or picked one size at a time (the size grid
 * already takes quantities). Its own switch, so a shop can have it on one screen only. Default off.
 */
export function isSaleOrderAskQtyDialogEnabled(
  saleSettings?: { sale_order_ask_qty_dialog?: boolean | null } | null,
): boolean {
  return saleSettings?.sale_order_ask_qty_dialog === true;
}

/**
 * Settings → Sale → "Sale Order size window: MRP wise rows": one block per MRP in the Sale Order
 * size window when an article's colours have different MRPs. Default on; off = one row per colour
 * (Tausif, 1 Jan 2027: "some user not want MRP wise size want to give disable option").
 */
export function isSaleOrderMrpRowsEnabled(
  saleSettings?: { sale_order_mrp_rows?: boolean | null } | null,
): boolean {
  return saleSettings?.sale_order_mrp_rows !== false;
}
