/**
 * Field Sales → New Order: when to offer "Unsaved Sale Order Found — Resume / Start fresh"
 * (Jindal Trading, Dec 2026: the question kept coming back after Back).
 */

type DraftLike = { orderItems?: unknown; selectedCustomer?: { id?: string } | null } | null | undefined;

/** Ask only for a draft that holds products, and only when no new order has been started. */
export function shouldOfferSalesmanDraft(draft: DraftLike, currentItemCount: number, dismissed?: string | null): boolean {
  const items = Array.isArray(draft?.orderItems) ? draft!.orderItems : [];
  if (items.length === 0 || currentItemCount > 0) return false;
  return !dismissed || dismissed !== salesmanDraftSignature(draft);
}

/** Tells one saved draft from another (customer + products + quantities). */
export function salesmanDraftSignature(draft: DraftLike): string {
  const items = (Array.isArray(draft?.orderItems) ? draft!.orderItems : []) as Array<{
    variant?: { id?: string };
    quantity?: number;
  }>;
  const lines = items.map((i) => `${i?.variant?.id ?? ""}x${Number(i?.quantity) || 0}`).sort();
  return `${draft?.selectedCustomer?.id ?? ""}|${lines.join(",")}`;
}

const dismissedKey = (orgId: string, userId: string) => `ezzy-salesman-draft-dismissed:${orgId}:${userId}`;

/** The draft the salesman closed the question for (phone Back) in this app session. */
export function readDismissedSalesmanDraft(orgId: string | undefined, userId: string | undefined): string | null {
  if (!orgId || !userId) return null;
  try {
    return sessionStorage.getItem(dismissedKey(orgId, userId));
  } catch {
    return null;
  }
}

export function writeDismissedSalesmanDraft(orgId: string | undefined, userId: string | undefined, signature: string | null) {
  if (!orgId || !userId) return;
  try {
    if (signature) sessionStorage.setItem(dismissedKey(orgId, userId), signature);
    else sessionStorage.removeItem(dismissedKey(orgId, userId));
  } catch {
    /* blocked */
  }
}
