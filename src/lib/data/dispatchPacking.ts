import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isMissingOrderDispatchDetails,
  loadDispatchTarget,
  saveDispatchDetails,
  type DispatchDetails,
  type DispatchTarget,
} from "@/lib/data/saleDispatchDetails";

/**
 * Sales → Dispatch "Packing" step (Dec 2026), like the warehouse packing of a manufacturing lot:
 * Pending → Pack (boxes, cartons, rolls, a photo if needed) → Packing tab → Next: Dispatch.
 *
 * Packing keys sit in the same JSON as the dispatch details the invoice prints
 * (saleDispatchDetails.ts): `sales.b2b_details` on a bill, `sale_orders.dispatch_details` on an
 * order. For an order row they are also copied onto the order, so the Dispatch tabs can tell a
 * packed order from one still to pack without reading its bill.
 *
 * Keys: boxes (whole number), packing_note, packing_photos (image URLs), packed_by, packed_at (ISO).
 */
export type PackingInfo = {
  boxes?: number;
  packing_note?: string;
  packing_photos?: string[];
  packed_by?: string;
  packed_at?: string;
};

export const PACKING_KEYS = ["boxes", "packing_note", "packing_photos", "packed_by", "packed_at"] as const;

const asObject = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

/** The packing part of a bill's b2b_details / an order's dispatch_details. */
export function packingOf(raw: unknown): PackingInfo {
  const r = asObject(raw);
  const out: PackingInfo = {};
  const boxes = Number(r.boxes);
  if (r.boxes != null && r.boxes !== "" && Number.isInteger(boxes) && boxes >= 0) out.boxes = boxes;
  if (typeof r.packing_note === "string" && r.packing_note.trim()) out.packing_note = r.packing_note.trim();
  if (Array.isArray(r.packing_photos)) {
    const urls = r.packing_photos.filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u));
    if (urls.length > 0) out.packing_photos = urls;
  }
  if (typeof r.packed_by === "string" && r.packed_by.trim()) out.packed_by = r.packed_by.trim();
  if (typeof r.packed_at === "string" && r.packed_at) out.packed_at = r.packed_at;
  return out;
}

/** Boxes from the form: empty = not given; else a whole number 0..99,999. */
export function parseBoxes(v: string): number | undefined {
  const t = (v || "").replace(/,/g, "").trim();
  if (!t) return undefined;
  const n = Number(t);
  if (!Number.isInteger(n) || n < 0 || n > 99999) throw new Error("Boxes must be a whole number");
  return n;
}

/** JSON with the packing keys replaced by `packing` (others kept). */
export function mergePacking(existing: unknown, packing: PackingInfo): Record<string, unknown> | null {
  const out: Record<string, unknown> = { ...asObject(existing) };
  for (const k of PACKING_KEYS) delete out[k];
  for (const [k, v] of Object.entries(packing)) {
    if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) continue;
    out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** At least one count, so a packed parcel says what went out. */
export function packingHasCount(details: DispatchDetails, packing: PackingInfo): boolean {
  return (packing.boxes ?? 0) > 0 || (details.cartons ?? 0) > 0 || (details.rolls ?? 0) > 0;
}

async function writePackingKeys(
  client: SupabaseClient,
  orgId: string,
  table: "sales" | "sale_orders",
  id: string,
  packing: PackingInfo,
): Promise<void> {
  const col = table === "sales" ? "b2b_details" : "dispatch_details";
  const { data, error: readErr } = await client.from(table).select(col).eq("id", id).maybeSingle();
  if (readErr) throw readErr;
  const next = mergePacking((data as Record<string, unknown> | null)?.[col], packing);
  const { error } = await client
    .from(table)
    .update({ [col]: next } as never)
    .eq("id", id)
    .eq("organization_id", orgId);
  if (error) throw error;
}

const sql183 = "Run SQL 183 in the database first (packing details on sale orders).";

/**
 * Save the Packing form: dispatch details (cartons, rolls, transport…) and packing keys on the
 * row's target, and the packing keys on the order too for an order row.
 */
export async function savePacking(
  client: SupabaseClient,
  orgId: string,
  row: { id: string; kind?: "order" | "bill" },
  target: DispatchTarget,
  details: DispatchDetails,
  packing: PackingInfo,
): Promise<void> {
  await saveDispatchDetails(client, orgId, target, details);
  try {
    await writePackingKeys(client, orgId, target.table, target.id, packing);
    if (row.kind !== "bill" && !(target.table === "sale_orders" && target.id === row.id)) {
      await writePackingKeys(client, orgId, "sale_orders", row.id, packing);
    }
  } catch (e) {
    if (isMissingOrderDispatchDetails(e as { code?: string; message?: string })) throw new Error(sql183);
    throw e;
  }
}

/** Packing → back to Pending: the packed mark goes, the counts and photos stay for next time. */
export async function clearPacked(client: SupabaseClient, orgId: string, row: { id: string; kind?: "order" | "bill" }): Promise<void> {
  const target = await loadDispatchTarget(client, row);
  const unpack = async (table: "sales" | "sale_orders", id: string) => {
    const col = table === "sales" ? "b2b_details" : "dispatch_details";
    const { data, error } = await client.from(table).select(col).eq("id", id).maybeSingle();
    if (error) throw error;
    const cur = packingOf((data as Record<string, unknown> | null)?.[col]);
    delete cur.packed_at;
    await writePackingKeys(client, orgId, table, id, cur);
  };
  try {
    await unpack(target.table, target.id);
    if (row.kind !== "bill" && !(target.table === "sale_orders" && target.id === row.id)) await unpack("sale_orders", row.id);
  } catch (e) {
    if (isMissingOrderDispatchDetails(e as { code?: string; message?: string })) throw new Error(sql183);
    throw e;
  }
}

/** Storage path for a packing photo (product-images bucket, like manufacturing photos). */
export function packingPhotoPath(orgId: string, rowId: string, ext: string, now = Date.now()): string {
  return `${orgId}/dispatch/${rowId}/pack-${now}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
}
