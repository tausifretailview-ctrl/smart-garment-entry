import { supabase } from "@/integrations/supabase/client";
import { isUniversalBrandBarcode } from "@/utils/sizeGridBrandBarcode";
import { hasRealCustomerName } from "@/utils/posSrRequiresParty";
import { countSoldAndReturnedForSaleReturn, saleReturnLineMatch } from "@/utils/saleReturnBarcodeLookup";

/**
 * Settings → Sale "Company barcode returns need this shop's bill" (default off).
 *
 * Branded goods (Jockey, Campus…) carry the company's universal barcode, so the SAME code is in
 * every shop. The old "has this shop sold it?" check passes in shop 2 for an item bought in
 * shop 1, because shop 2 has sold that code to someone else. A universal code cannot tell one
 * piece from another, so the only proof that THIS shop sold THIS piece is the buyer's bill:
 *
 * - bill no. loaded → the item must be on that bill (qty up to that bill's qty);
 * - customer picked (not walk-in) → sold to that customer in this shop, less their returns;
 * - mobile typed → sold on this shop's bills with that mobile;
 * - none of these → blocked for universal codes. Shop-series codes are unique per shop and keep
 *   the normal check.
 */
export type OwnShopProofSettings = { sale_return_universal_needs_own_bill?: boolean } | null | undefined;

export function isOwnShopProofRequired(saleSettings: unknown): boolean {
  return (saleSettings as OwnShopProofSettings)?.sale_return_universal_needs_own_bill === true;
}

export type OwnShopProofInput = {
  saleId?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
};

export type OwnShopProofScope =
  | { kind: "bill"; saleId: string }
  | { kind: "customer"; customerId: string }
  | { kind: "mobile"; last10: string }
  | { kind: "none" };

/** Last 10 digits of a usable mobile, or null. */
export function mobileLast10(phone: string | null | undefined): string | null {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
}

/**
 * Which proof the return has. A walk-in customer row ("Walk-in Customer", "Cash") is not proof:
 * every walk-in bill of the shop is on it.
 */
export function ownShopProofScope(input: OwnShopProofInput): OwnShopProofScope {
  if (input.saleId) return { kind: "bill", saleId: input.saleId };
  const nameIsWalkIn = (input.customerName ?? "").trim() !== "" && !hasRealCustomerName(input.customerName);
  if (input.customerId && !nameIsWalkIn) return { kind: "customer", customerId: input.customerId };
  const last10 = mobileLast10(input.customerPhone);
  if (last10) return { kind: "mobile", last10 };
  return { kind: "none" };
}

export type OwnShopProofResult =
  | { ok: true }
  | { ok: false; reason: "no-proof" | "not-sold-to-party" | "over-limit"; maxReturnable: number };

/** Pure gate: sold/returned counts for the proof scope → allowed or why not. */
export function gateOwnShopProof(
  scope: OwnShopProofScope,
  scopedSold: number,
  scopedMaxReturnable: number,
  proposedTotalCartQty: number,
): OwnShopProofResult {
  if (scope.kind === "none") return { ok: false, reason: "no-proof", maxReturnable: 0 };
  if (scopedSold <= 0) return { ok: false, reason: "not-sold-to-party", maxReturnable: 0 };
  if (proposedTotalCartQty > scopedMaxReturnable) {
    return { ok: false, reason: "over-limit", maxReturnable: Math.max(0, scopedMaxReturnable) };
  }
  return { ok: true };
}

/** Sold − returned for this item, limited to the proof (one bill, one customer or one mobile). */
export async function countSoldAndReturnedForProof(
  organizationId: string,
  variantId: string,
  barcode: string,
  scope: OwnShopProofScope,
): Promise<{ sold: number; maxReturnable: number }> {
  if (scope.kind === "none") return { sold: 0, maxReturnable: 0 };
  const match = saleReturnLineMatch(variantId, barcode);

  let soldQ = supabase
    .from("sale_items")
    .select("quantity, sales!sale_items_sale_id_fkey!inner(organization_id, deleted_at, customer_id, customer_phone)")
    .eq("sales.organization_id", organizationId)
    .is("sales.deleted_at", null)
    .is("deleted_at", null)
    .or(match);
  if (scope.kind === "bill") soldQ = soldQ.eq("sale_id", scope.saleId);
  if (scope.kind === "customer") soldQ = soldQ.eq("sales.customer_id", scope.customerId);
  if (scope.kind === "mobile") soldQ = soldQ.ilike("sales.customer_phone", `%${scope.last10}`);
  const { data: soldRows, error: soldErr } = await soldQ;
  if (soldErr) throw soldErr;
  const sold = (soldRows || []).reduce((sum, r) => sum + (Number((r as { quantity?: number }).quantity) || 0), 0);
  if (sold <= 0) return { sold: 0, maxReturnable: 0 };

  // Shop-wide cap: never more than the shop has sold less everything already returned.
  const shop = await countSoldAndReturnedForSaleReturn(organizationId, variantId, barcode);

  // Returns already made against this bill / by this customer. Returns carry no mobile, so a
  // mobile proof is capped by the shop-wide figure only.
  let returned = 0;
  if (scope.kind === "bill" || scope.kind === "customer") {
    let retQ = supabase
      .from("sale_return_items")
      .select("quantity, sale_returns!inner(organization_id, deleted_at, customer_id, linked_sale_id)")
      .eq("sale_returns.organization_id", organizationId)
      .is("sale_returns.deleted_at", null)
      .is("deleted_at", null)
      .or(match);
    retQ =
      scope.kind === "bill"
        ? retQ.eq("sale_returns.linked_sale_id", scope.saleId)
        : retQ.eq("sale_returns.customer_id", scope.customerId);
    const { data: retRows, error: retErr } = await retQ;
    if (retErr) throw retErr;
    returned = (retRows || []).reduce((sum, r) => sum + (Number((r as { quantity?: number }).quantity) || 0), 0);
  }

  return { sold, maxReturnable: Math.min(sold - returned, shop.maxReturnable) };
}

/** Is this sku's code a company (universal) barcode? Reads barcode_source when not passed. */
export async function isUniversalReturnBarcode(
  variantId: string,
  barcode: string | null | undefined,
  barcodeSource?: string | null,
): Promise<boolean> {
  if (isUniversalBrandBarcode(barcode, barcodeSource)) return true;
  if (barcodeSource != null || !variantId) return false;
  const { data } = await supabase
    .from("product_variants")
    .select("barcode, barcode_source")
    .eq("id", variantId)
    .maybeSingle();
  if (!data) return false;
  return isUniversalBrandBarcode(data.barcode, data.barcode_source);
}

/** Cashier message for a blocked company-barcode return. */
export function ownShopProofMessage(result: Exclude<OwnShopProofResult, { ok: true }>, scope: OwnShopProofScope): {
  title: string;
  description: string;
} {
  if (result.reason === "no-proof") {
    return {
      title: "Bill of this shop needed",
      description:
        "This is a company barcode (same code in every shop), so it may have been bought in another shop. " +
        "Type the original Sale Bill No and press Lookup, or pick the customer / mobile, then scan again.",
    };
  }
  if (result.reason === "not-sold-to-party") {
    const who =
      scope.kind === "bill" ? "on this bill" : scope.kind === "mobile" ? "to this mobile number" : "to this customer";
    return {
      title: "Not sold in this shop",
      description: `This item was not sold ${who} in this shop. It may be from another shop: check the customer's bill.`,
    };
  }
  return {
    title: "Return limit reached",
    description:
      result.maxReturnable <= 0
        ? "All units sold to this customer / on this bill are already returned."
        : `Only ${result.maxReturnable} can be returned against this customer / bill.`,
  };
}

/**
 * Full check for one return line. Returns null when the line may be added (setting off, shop
 * code, or proof found), or the message to show.
 * Fails open on a network error, like the other sale-return checks.
 */
export async function checkOwnShopProof(args: {
  saleSettings: unknown;
  organizationId: string;
  variantId: string;
  barcode: string | null | undefined;
  barcodeSource?: string | null;
  proposedTotalCartQty: number;
  proof: OwnShopProofInput;
}): Promise<{ title: string; description: string } | null> {
  if (!isOwnShopProofRequired(args.saleSettings) || !args.organizationId) return null;
  try {
    if (!(await isUniversalReturnBarcode(args.variantId, args.barcode, args.barcodeSource))) return null;
    const scope = ownShopProofScope(args.proof);
    const counts = await countSoldAndReturnedForProof(
      args.organizationId,
      args.variantId,
      String(args.barcode ?? "").trim(),
      scope,
    );
    const result = gateOwnShopProof(scope, counts.sold, counts.maxReturnable, args.proposedTotalCartQty);
    if (result.ok === true) return null;
    return ownShopProofMessage(result, scope);
  } catch (err) {
    console.error("Company-barcode return check failed:", err);
    return null;
  }
}
