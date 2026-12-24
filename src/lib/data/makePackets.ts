/**
 * Make Packets (packet barcodes, SQL 217): loose pieces into size group packets in one
 * database step (make_packets). See supabase/migrations/20280104120000_packet_barcodes.sql.
 */
import type { PacketLine } from "@/utils/packetBarcodes";

type DbError = { code?: string; message?: string } | null;
export type MakePacketsDb = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }>;
};

export type MadePacketLine = { variantId: string; packets: number; pcs: number; stockAfter: number };
export type MakePacketsResult = {
  billNumber: string | null;
  pieces: number;
  packets: number;
  looseAfter: number;
  made: MadePacketLine[];
};

export const PACKET_SQL_HINT = "Run SQL 217 (packet barcodes) in the database first.";

/** pack_pcs column or make_packets function not there yet. */
export function isMissingPacketSql(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883" || err.code === "42703") return true;
  const msg = String(err.message || "");
  return /make_packets|pack_pcs/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

export async function makePackets(
  db: MakePacketsDb,
  args: { organizationId: string; fromVariantId: string; lines: PacketLine[]; notes?: string },
): Promise<MakePacketsResult> {
  const { data, error } = await db.rpc("make_packets", {
    p_organization_id: args.organizationId,
    p_from_variant_id: args.fromVariantId,
    p_lines: args.lines,
    p_notes: args.notes?.trim() || null,
  });
  if (error) {
    if (isMissingPacketSql(error)) throw new Error(PACKET_SQL_HINT);
    throw new Error(error.message || "Packets not saved");
  }
  const r = (data ?? {}) as Record<string, unknown>;
  const made = Array.isArray(r.made) ? (r.made as Record<string, unknown>[]) : [];
  return {
    billNumber: r.bill_number ? String(r.bill_number) : null,
    pieces: Number(r.pieces) || 0,
    packets: Number(r.packets) || 0,
    looseAfter: Number(r.loose_after) || 0,
    made: made.map((m) => ({
      variantId: String(m.variant_id ?? ""),
      packets: Number(m.packets) || 0,
      pcs: Number(m.pcs) || 0,
      stockAfter: Number(m.stock_after) || 0,
    })),
  };
}
