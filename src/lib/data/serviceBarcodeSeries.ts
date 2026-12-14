import { supabase } from "@/integrations/supabase/client";
import { findTakenGeneratedBarcodes } from "@/utils/barcodeCollisionGuard";

/**
 * Service products get their own short barcode series: 1, 2, 3 ... per shop (Dec 2026).
 *
 * nextServiceBarcode only suggests the number shown in the Add New Product window; nothing is
 * reserved, and the user may type their own. The database function next_service_barcode
 * (SQL 181) skips numbers used by any item of the shop (or of the shop group with Common
 * barcode series on). Until that SQL is run, a smaller check from the screen is used.
 * Returns "" when no number could be found: the normal series then fills it on save.
 */

/** Short plain number of the service series (no leading 0, up to 7 digits). */
export const SERVICE_BARCODE_PATTERN = /^[1-9]\d{0,6}$/;

type RpcError = { code?: string; message?: string } | null;

function isMissingServiceRpc(err: RpcError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /next_service_barcode/i.test(msg) && /schema cache|does not exist/i.test(msg);
}

/** Highest service-series number in a list of barcodes, or 0. */
export function highestServiceBarcode(barcodes: readonly (string | null | undefined)[]): number {
  let max = 0;
  for (const b of barcodes) {
    const s = String(b ?? "").trim();
    if (SERVICE_BARCODE_PATTERN.test(s)) max = Math.max(max, Number(s));
  }
  return max;
}

const FALLBACK_ROUNDS = 5;
const FALLBACK_CHUNK = 100;

async function nextServiceBarcodeFallback(orgId: string): Promise<string> {
  const { data, error } = await supabase
    .from("product_variants")
    .select("barcode, products!inner(product_type, deleted_at)")
    .eq("organization_id", orgId)
    .eq("products.product_type", "service")
    .is("products.deleted_at", null)
    .is("deleted_at", null)
    .limit(5000);
  if (error) throw error;
  let from = highestServiceBarcode(((data as { barcode: string | null }[] | null) ?? []).map((r) => r.barcode)) + 1;
  for (let round = 0; round < FALLBACK_ROUNDS; round++) {
    const candidates = Array.from({ length: FALLBACK_CHUNK }, (_, i) => String(from + i));
    const taken = await findTakenGeneratedBarcodes(orgId, candidates);
    const free = candidates.find((c) => !taken.has(c));
    if (free) return free;
    from += FALLBACK_CHUNK;
  }
  return "";
}

export async function nextServiceBarcode(orgId: string): Promise<string> {
  if (!orgId) return "";
  const { data, error } = await supabase.rpc("next_service_barcode" as never, {
    p_organization_id: orgId,
  } as never);
  if (!error) return data ? String(data).trim() : "";
  if (!isMissingServiceRpc(error as RpcError)) throw error;
  return nextServiceBarcodeFallback(orgId);
}
