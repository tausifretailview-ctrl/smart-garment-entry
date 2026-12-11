/**
 * Previous / Next / Last bill (buttons, Page Up, Page Down, End) replace the cart on screen with
 * a saved bill. They used to do it with no warning, so items scanned for a customer and not yet
 * paid were silently lost (RANAWAT'S, Dec 2026: Brow pencil and Clutchbag missing from bills).
 */
export type OpenCartLine = { variantId?: string | null; quantity?: number | string | null };

export function openCartHasUnsavedItems(args: {
  items: OpenCartLine[];
  currentSaleId: string | null | undefined;
  isHeldSale: boolean;
  originalItemsForEdit: OpenCartLine[];
}): boolean {
  const { items, currentSaleId, isHeldSale, originalItemsForEdit } = args;
  if (!items.length) return false;
  // A new bill (or a resumed held bill) with items on screen is not saved yet.
  if (!currentSaleId || isHeldSale) return true;
  // A saved bill being viewed: only unsaved when its lines were changed.
  if (items.length !== originalItemsForEdit.length) return true;
  return items.some((it, i) => {
    const orig = originalItemsForEdit[i];
    return !orig || orig.variantId !== it.variantId || Number(orig.quantity) !== Number(it.quantity);
  });
}

export function openCartLeaveMessage(args: {
  billLabel: string;
  qty: number;
  amount: string;
  target: string;
}): string {
  return (
    `${args.billLabel} has ${args.qty} qty (₹${args.amount}) on screen that is not saved.\n\n` +
    `Opening ${args.target} will remove these items from the screen. ` +
    `Press Cancel to go back and finish the bill (Cash / UPI / Card / Hold).`
  );
}
