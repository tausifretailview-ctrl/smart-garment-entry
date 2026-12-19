/**
 * Product Master "Purchase Discount" → the DISC % of a purchase bill line.
 *
 * The product keeps the discount as a percent or as a flat ₹ per piece. A purchase line only has
 * DISC %, so a ₹ discount is turned into the percent of that line's purchase rate
 * (₹50 off a ₹500 rate = 10%). Before this, a ₹ discount came in as 0, and lines added by
 * barcode scan or from the inline row never took the product's discount at all.
 */
export function productPurchaseDiscountPercent(
  product: { purchase_discount_type?: string | null; purchase_discount_value?: number | null } | null | undefined,
  purPrice: number,
): number {
  const value = Number(product?.purchase_discount_value) || 0;
  if (!(value > 0)) return 0;
  const type = product?.purchase_discount_type;
  if (!type || type === "percent") return Math.min(100, value);
  if (type === "flat") {
    const rate = Number(purPrice) || 0;
    if (!(rate > 0)) return 0;
    return Math.min(100, Math.round((value / rate) * 100 * 100) / 100);
  }
  return 0;
}

/**
 * DISC % of a saved purchase line. purchase_items has no discount column: the line total is
 * saved after the line discount, so the percent is what the total is below qty × rate.
 * Returns 0 when the total is not below (or is 0 / missing), so odd rows stay as they were.
 */
export function savedPurchaseLineDiscountPercent(subTotal: number, savedLineTotal: number): number {
  const sub = Number(subTotal) || 0;
  const total = Number(savedLineTotal) || 0;
  if (!(sub > 0) || !(total > 0) || total >= sub - 0.005) return 0;
  return Math.round((1 - total / sub) * 100 * 100) / 100;
}
