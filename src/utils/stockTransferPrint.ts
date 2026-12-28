import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { appPrint } from "@/utils/appPrint";
import { buildTransferNoteHtml, transferStatus } from "@/utils/stockTransfer";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const STATUS_TEXT = {
  pending: "WAITING TO BE RECEIVED",
  accepted: null,
  rejected: "REJECTED",
  cancelled: "CANCELLED",
} as const;

/** A4 transfer note for one transfer (Entry after send, Dashboard print button). */
export async function printStockTransferNote(transferId: string, shopName: (id: string) => string): Promise<void> {
  const [{ data: t, error: tErr }, { data: items, error: iErr }] = await Promise.all([
    db.from("stock_transfers").select("*").eq("id", transferId).single(),
    db
      .from("stock_transfer_items")
      .select("product_name, barcode, size, color, qty, unit_cost, line_value, from_variant_id, to_variant_id")
      .eq("transfer_id", transferId)
      .order("created_at"),
  ]);
  if (tErr || iErr || !t) {
    toast.error("Could not load the transfer for printing");
    return;
  }
  const status = transferStatus(t);
  const lines = await withSalePrices(items || []);
  const html = buildTransferNoteHtml({
    transfer_number: t.transfer_number,
    transfer_date: t.transfer_date,
    from_name: shopName(t.from_organization_id),
    to_name: shopName(t.to_organization_id),
    notes: t.notes,
    cancelled: status === "cancelled",
    status_text: STATUS_TEXT[status],
    items: lines,
  });
  const res = await appPrint({ type: "report", html, silent: false });
  if (!res.success && res.error) toast.error(res.error);
}

interface PrintLine {
  product_name: string | null;
  barcode: string | null;
  size: string | null;
  color: string | null;
  qty: number;
  unit_cost: number;
  line_value: number;
  from_variant_id: string | null;
  to_variant_id: string | null;
}

/**
 * The note prints sale price, not purchase cost. Each line takes the sale price of
 * the size that was sent (the same barcode can be on several sizes with different
 * prices). If the sending shop's size can't be read, the receiving shop's is used.
 */
async function withSalePrices(items: PrintLine[]) {
  const ids = [
    ...new Set(items.flatMap((i) => [i.from_variant_id, i.to_variant_id]).filter((x): x is string => !!x)),
  ];
  const price = new Map<string, number>();
  for (let k = 0; k < ids.length; k += 200) {
    const { data } = await db
      .from("product_variants")
      .select("id, sale_price, mrp")
      .in("id", ids.slice(k, k + 200));
    for (const v of (data || []) as { id: string; sale_price: number | null; mrp: number | null }[]) {
      const p = Number(v.sale_price) || Number(v.mrp) || 0;
      if (p > 0) price.set(v.id, p);
    }
  }
  return items.map((i) => ({
    ...i,
    sale_price: (i.from_variant_id && price.get(i.from_variant_id)) || (i.to_variant_id && price.get(i.to_variant_id)) || 0,
  }));
}
