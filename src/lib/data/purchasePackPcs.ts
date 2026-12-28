/**
 * Packet barcodes on the Purchase Bill (Settings → Purchase, SQL 217): the "Pcs/Pkt" box of each
 * line is the item's product_variants.pack_pcs. Read when lines come on the bill; written after
 * the bill saves (the save itself is unchanged).
 */
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { packPcsOf } from "@/utils/packetBarcodes";

type DbError = { code?: string; message?: string } | null;
type Query = PromiseLike<{ data: unknown; error: DbError }>;
export type PurchasePackPcsDb = {
  from: (table: "product_variants") => {
    select: (cols: string) => { eq: (c: string, v: string) => { in: (c: string, v: string[]) => { order: (c: string) => Query } } };
    update: (row: { pack_pcs: number | null }) => { eq: (c: string, v: string) => { in: (c: string, v: string[]) => Query } };
  };
};

/** sku id → pieces per packet ("" for a normal line). */
export async function fetchPackPcsBySku(db: PurchasePackPcsDb, orgId: string, skuIds: readonly string[]): Promise<Map<string, string>> {
  const rows = await fetchInIdBatches<{ id: string; pack_pcs: number | null }>([...skuIds], (batch) =>
    db.from("product_variants").select("id, pack_pcs").eq("organization_id", orgId).in("id", batch).order("id") as never,
  );
  const out = new Map<string, string>();
  for (const id of skuIds) out.set(id, "");
  for (const r of rows) {
    const v = packPcsOf(r);
    out.set(r.id, v ? String(v) : "");
  }
  return out;
}

/**
 * What to write: one group per value. A line whose box was never filled (undefined) is left
 * alone; a box cleared to "" makes the item a normal line again.
 */
export function packPcsWrites(lines: readonly { sku_id?: string; pack_pcs?: string }[]): Map<number | null, string[]> {
  const bySku = new Map<string, number | null>();
  for (const l of lines) {
    if (!l.sku_id || l.pack_pcs === undefined) continue;
    const n = Math.floor(Number(String(l.pack_pcs).replace(/[^0-9]/g, "")) || 0);
    bySku.set(l.sku_id, n > 1 && n <= 10000 ? n : null);
  }
  const groups = new Map<number | null, string[]>();
  for (const [sku, v] of bySku) groups.set(v, [...(groups.get(v) ?? []), sku]);
  return groups;
}

export async function savePackPcsForLines(
  db: PurchasePackPcsDb,
  orgId: string,
  lines: readonly { sku_id?: string; pack_pcs?: string }[],
): Promise<void> {
  for (const [value, skus] of packPcsWrites(lines)) {
    for (let i = 0; i < skus.length; i += 100) {
      const { error } = await db
        .from("product_variants")
        .update({ pack_pcs: value })
        .eq("organization_id", orgId)
        .in("id", skus.slice(i, i + 100));
      if (error) throw new Error(error.message || "Pieces per packet not saved");
    }
  }
}
