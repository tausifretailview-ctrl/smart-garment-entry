/**
 * Wholesale distributor options on Purchase Entry (Settings → Purchase). Each is a
 * per-shop switch in purchase_settings, OFF by default, so other shops see no change.
 *
 * - matrix_qty_window: after a product is picked, the size window shows sizes down and
 *   colours across (one qty box per colour + size) with live stock under each box.
 * - size_wise_view: Barcode wise / Size wise switch on the bill; Size wise shows one row per
 *   product with each colour on its own line and size | qty boxes.
 * - search_name_only: the search list shows each product name once (no brand/category/colour
 *   chips); details come in the size window after the pick.
 * - hide_category_style_brand: category, style and brand are not shown on the purchase bill lines and search (Add New Product still shows them, so the product master gets them).
 * - manual_barcode_edit: click a line's barcode to type or scan the shop's own barcode.
 */
export type WholesalePurchaseOptions = {
  matrixQtyWindow: boolean;
  sizeWiseView: boolean;
  searchNameOnly: boolean;
  hideCategoryStyleBrand: boolean;
  manualBarcodeEdit: boolean;
};

export const WHOLESALE_PURCHASE_KEYS = {
  matrixQtyWindow: "wholesale_matrix_qty_window",
  sizeWiseView: "wholesale_size_wise_view",
  searchNameOnly: "wholesale_search_name_only",
  hideCategoryStyleBrand: "wholesale_hide_category_style_brand",
  manualBarcodeEdit: "wholesale_manual_barcode_edit",
} as const;

export function readWholesalePurchaseOptions(purchaseSettings: unknown): WholesalePurchaseOptions {
  const s = (purchaseSettings && typeof purchaseSettings === "object" ? purchaseSettings : {}) as Record<string, unknown>;
  const on = (k: string) => s[k] === true;
  return {
    matrixQtyWindow: on(WHOLESALE_PURCHASE_KEYS.matrixQtyWindow),
    sizeWiseView: on(WHOLESALE_PURCHASE_KEYS.sizeWiseView),
    searchNameOnly: on(WHOLESALE_PURCHASE_KEYS.searchNameOnly),
    hideCategoryStyleBrand: on(WHOLESALE_PURCHASE_KEYS.hideCategoryStyleBrand),
    manualBarcodeEdit: on(WHOLESALE_PURCHASE_KEYS.manualBarcodeEdit),
  };
}
