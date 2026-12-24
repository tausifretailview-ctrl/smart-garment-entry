/**
 * Packet barcodes (SQL 217): pieces one scan of a size line stands for, read once per line and
 * kept for the session. Only called when Settings → Purchase "Packet barcodes" is on, so shops
 * without the column never send this read. A failed read counts as a normal line (1 piece).
 */
import { packPcsOf } from "@/utils/packetBarcodes";

type Reader = (variantId: string) => PromiseLike<{ data: { pack_pcs?: number | null } | null; error: unknown }>;

export function createPackPcsLookup(read: Reader) {
  const cache = new Map<string, number | null>();
  return {
    /** Known value straight from the row (search results that carry pack_pcs), else one read. */
    async get(variantId: string, row?: { pack_pcs?: number | string | null } | null): Promise<number | null> {
      if (row && row.pack_pcs !== undefined) {
        const v = packPcsOf(row);
        cache.set(variantId, v);
        return v;
      }
      if (cache.has(variantId)) return cache.get(variantId) ?? null;
      try {
        const { data, error } = await read(variantId);
        const v = error ? null : packPcsOf(data);
        if (!error) cache.set(variantId, v);
        return v;
      } catch {
        return null;
      }
    },
    forget(variantId?: string) {
      if (variantId) cache.delete(variantId);
      else cache.clear();
    },
  };
}
