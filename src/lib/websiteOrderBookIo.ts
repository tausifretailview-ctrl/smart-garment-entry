import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { colorKey, fetchColorImageMap } from "@/lib/data/productColorImages";
import { fetchProductImageMap } from "@/lib/productImages";

/**
 * After the POS bill for a website order is saved: mark the order Billed (frees its held
 * stock). Works for any login of the shop (SQL 190, mark_website_order_billed); false when the
 * SQL has not run yet or the call failed.
 */
export async function markWebsiteOrderBilled(orderId: string, saleId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("mark_website_order_billed" as never, {
      p_order_id: orderId,
      p_sale_id: saleId,
    } as never);
    return !error && data === true;
  } catch {
    return false;
  }
}

/**
 * Website order billed: keep the shopper's delivery address in Customer Master. Fills only
 * blanks (address, print PIN), never overwrites what the shop typed. The customer is the bill's
 * customer (saleId) or the one given. Never throws: the bill is already saved.
 * Tausif, 22 Dec 2026: the order's address did not reach the customer / the printed bill.
 */
export async function fillCustomerAddressFromWebsiteOrder(
  orgId: string,
  target: { customerId?: string | null; saleId?: string | null },
  address: string | null | undefined,
  pincode: string | null | undefined,
): Promise<boolean> {
  const street = String(address ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  const pin = String(pincode ?? "").replace(/\D/g, "").slice(0, 6);
  if (!orgId || (!street && !pin)) return false;
  try {
    let customerId = target.customerId ?? null;
    if (!customerId && target.saleId) {
      const { data } = await supabase
        .from("sales")
        .select("customer_id")
        .eq("id", target.saleId)
        .eq("organization_id", orgId)
        .maybeSingle();
      customerId = (data as { customer_id?: string | null } | null)?.customer_id ?? null;
    }
    if (!customerId) return false;
    const { data: row, error } = await supabase
      .from("customers")
      .select("address, print_address, print_pincode")
      .eq("id", customerId)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (error || !row) return false;
    const current = row as { address?: string | null; print_address?: string | null; print_pincode?: string | null };
    const patch: { address?: string; print_pincode?: string } = {};
    if (street && !String(current.address ?? "").trim()) patch.address = street;
    // PIN goes to "Print on bill" PIN only while the print street is blank: the bill then prints
    // "address, PIN" (composePrintAddress), as the website order shows it.
    if (pin && !String(current.print_pincode ?? "").trim() && !String(current.print_address ?? "").trim()) {
      const addressNow = patch.address ?? String(current.address ?? "");
      if (!addressNow.includes(pin)) patch.print_pincode = pin;
    }
    if (Object.keys(patch).length === 0) return false;
    const { error: upErr } = await supabase
      .from("customers")
      .update(patch)
      .eq("id", customerId)
      .eq("organization_id", orgId);
    return !upErr;
  } catch {
    return false;
  }
}

/** What Order Book shows for an ordered size: photo, name, size, colour and barcode. */
export type WebsiteOrderPieceInfo = {
  variantId: string;
  productName: string;
  size: string | null;
  color: string | null;
  barcode: string | null;
  imageUrl: string | null;
};

export type WebsiteOrderPieceLookup = {
  byVariant: Map<string, WebsiteOrderPieceInfo>;
  byBarcode: Map<string, WebsiteOrderPieceInfo>;
};

/**
 * Photo and barcode of the ordered sizes. Colour photo first (Photos page), else the product's
 * main photo. Never throws: Order Book still shows the order text without them.
 */
export async function fetchWebsiteOrderPieces(
  orgId: string,
  variantIds: string[],
  barcodes: string[],
): Promise<WebsiteOrderPieceLookup> {
  const out: WebsiteOrderPieceLookup = { byVariant: new Map(), byBarcode: new Map() };
  const ids = [...new Set(variantIds.filter(Boolean))];
  const codes = [...new Set(barcodes.filter(Boolean))];
  if (!orgId || (ids.length === 0 && codes.length === 0)) return out;
  type VariantRow = {
    id: string;
    barcode: string | null;
    size: string | null;
    color: string | null;
    product_id: string;
    products: { product_name: string | null; color: string | null } | null;
  };
  const select = "id, barcode, size, color, product_id, products(product_name, color)";
  try {
    const rows: VariantRow[] = [];
    if (ids.length > 0) {
      rows.push(
        ...(await fetchInIdBatches<VariantRow>(ids, (batch) =>
          supabase.from("product_variants").select(select).eq("organization_id", orgId).in("id", batch).order("id") as never,
        )),
      );
    }
    if (codes.length > 0) {
      const { data } = await supabase
        .from("product_variants")
        .select(select)
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .in("barcode", codes);
      rows.push(...((data || []) as unknown as VariantRow[]));
    }
    const productIds = [...new Set(rows.map((r) => r.product_id))];
    const [mainPhotos, colorPhotos] = await Promise.all([
      fetchProductImageMap(orgId, productIds).catch(() => new Map<string, string>()),
      fetchColorImageMap(orgId, productIds),
    ]);
    for (const r of rows) {
      const color = r.color || r.products?.color || null;
      const info: WebsiteOrderPieceInfo = {
        variantId: r.id,
        productName: r.products?.product_name || "Product",
        size: r.size,
        color,
        barcode: r.barcode,
        imageUrl: colorPhotos.get(colorKey(r.product_id, color)) ?? mainPhotos.get(r.product_id) ?? null,
      };
      out.byVariant.set(r.id, info);
      if (r.barcode && codes.includes(r.barcode) && !out.byBarcode.has(r.barcode)) out.byBarcode.set(r.barcode, info);
    }
  } catch (err) {
    console.error("Website order pieces:", err);
  }
  return out;
}
