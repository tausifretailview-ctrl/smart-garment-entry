import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches, type RangeQuery } from "@/lib/data/fetchInIdBatches";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useToast } from "@/hooks/use-toast";
import { readyBarcodeItems, type ReadyLine, type ReadyVariantInfo } from "@/utils/mfgReady";
import { db, errMsg, isMissingMfgTable, packingsKey } from "./mfgData";

/** Head is in LIVE_STOCK_QUERY_HEADS: the "Stock now" column follows sale bills made elsewhere. */
export const READY_VARIANTS_KEY_HEAD = "mfg-ready-variants";
export const readyVariantsKey = (ids: readonly string[]) => [READY_VARIANTS_KEY_HEAD, [...ids].sort().join(",")];

/** Barcode, prices and stock of finished sizes as Product Master has them now. */
export async function fetchReadyVariants(ids: readonly string[]): Promise<ReadyVariantInfo[]> {
  return fetchInIdBatches<ReadyVariantInfo>(ids, (batch) =>
    supabase
      .from("product_variants")
      .select("id, barcode, size, color, mrp, sale_price, pur_price, stock_qty, products(product_name, brand, category, style, color, hsn_code, gst_per)")
      .in("id", batch)
      .order("id") as unknown as RangeQuery<ReadyVariantInfo>,
  );
}

export function useReadyVariants(ids: readonly string[], enabled = true) {
  return useQuery({
    queryKey: readyVariantsKey(ids),
    enabled: enabled && ids.length > 0,
    queryFn: () => fetchReadyVariants(ids),
  });
}

export interface LotPackedRow {
  id: string;
  lot_id: string;
  items: { variant_id: string; qty: number }[];
}

/**
 * Cartons packed from the given lots (every packing of each lot, not only the latest 500 the
 * warehouse list shows). The key starts with packingsKey, so saving a packing reloads it.
 * `missing` = SQL 177 not run yet.
 */
export function useLotsPacked(orgId: string, lotIds: readonly string[]) {
  return useQuery({
    queryKey: [...packingsKey(orgId), "by-lot", [...lotIds].sort().join(",")],
    enabled: !!orgId && lotIds.length > 0,
    queryFn: async (): Promise<{ rows: LotPackedRow[]; missing: boolean }> => {
      try {
        const rows = await fetchInIdBatches<LotPackedRow>(lotIds, (batch) =>
          db.from("mfg_packings").select("id, lot_id, items:mfg_packing_items(variant_id, qty)").in("lot_id", batch).order("id") as RangeQuery<LotPackedRow>,
        );
        return { rows: rows.map((r) => ({ ...r, items: r.items || [] })), missing: false };
      } catch (e) {
        if (isMissingMfgTable(e)) return { rows: [], missing: true };
        throw e;
      }
    },
  });
}

/**
 * Opens Barcode Printing with the ready pieces of a lot or a workshop receipt already on the
 * list, one line per size with its qty. `ref` shows there as the bill number.
 */
export function usePrintReadyBarcodes() {
  const { orgNavigate } = useOrgNavigation();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  const print = useCallback(
    async (ref: string, lines: readonly ReadyLine[]) => {
      const ids = lines.filter((l) => Number(l.qty) > 0).map((l) => l.variant_id);
      if (ids.length === 0) {
        toast({ title: "No ready pieces yet", description: "Put the ready pieces into stock first, then print their barcodes." });
        return;
      }
      setLoading(true);
      try {
        const purchaseItems = readyBarcodeItems(ref, lines, await fetchReadyVariants(ids));
        if (purchaseItems.length === 0) {
          toast({ title: "These sizes are not in Product Master any more", variant: "destructive" });
          return;
        }
        orgNavigate("/barcode-printing", { state: { purchaseItems } });
      } catch (e) {
        toast({ title: "Could not load the pieces for barcode printing", description: errMsg(e), variant: "destructive" });
      } finally {
        setLoading(false);
      }
    },
    [orgNavigate, toast],
  );

  return { print, loading };
}
