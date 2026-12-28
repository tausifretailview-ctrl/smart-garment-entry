/**
 * Packet barcodes (Settings → Purchase, SQL 217) on Barcode Printing: a purchase bill line holds
 * pieces, but a packet item gets one label per packet (5 pcs in packets of 5 → 1 label).
 * Only for shops with the switch on; a failed read leaves the counts as they were.
 */
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getOrgSettingsRow } from "@/hooks/useSettings";
import { fetchPackPcsBySku, type PurchasePackPcsDb } from "@/lib/data/purchasePackPcs";
import { packetLabelCount, readPacketBarcodesEnabled } from "@/utils/packetBarcodes";

export async function applyPacketLabelCounts(
  queryClient: QueryClient,
  orgId: string,
  items: { sku_id?: string | null; qty?: number }[],
): Promise<void> {
  try {
    const settings = await getOrgSettingsRow(queryClient, orgId);
    if (!readPacketBarcodesEnabled((settings as { purchase_settings?: unknown } | null)?.purchase_settings)) return;
    const skus = [...new Set(items.map((i) => i.sku_id).filter((id): id is string => !!id))];
    if (skus.length === 0) return;
    const bySku = await fetchPackPcsBySku(supabase as unknown as PurchasePackPcsDb, orgId, skus);
    for (const it of items) {
      const pack = Number(it.sku_id ? bySku.get(it.sku_id) : "") || 0;
      if (pack > 1) it.qty = packetLabelCount(it.qty ?? 0, pack);
    }
  } catch {
    // SQL 217 not run or settings unreadable: print as many labels as pieces, as before.
  }
}
