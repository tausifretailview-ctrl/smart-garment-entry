/**
 * Sale Bill "older stock of the same item" (Nov 2026).
 *
 * Garments get a new barcode on every repeat purchase (Settings → Purchase → Same barcode series
 * off; PurchaseEntry `forkVariantForPurchaseLine`), so one item — product, size, colour — can sit
 * under several barcodes. Salesmen pick the newest piece and the older one is left in the shop or
 * the godown. After a barcode is scanned, the line shows a small icon when the same item has
 * barcodes bought earlier with stock; the user opens it, sees where and how old they are, and may
 * switch the line to an older barcode. Nothing changes unless the user picks one.
 *
 * Read only: product_variants, batch_stock (purchase lots with their dates) and, with Godowns on,
 * godown_stock / godowns. No SQL needed.
 */
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

export type OlderStockVariantRow = {
  id: string;
  product_id: string;
  barcode: string | null;
  size: string | null;
  color: string | null;
  stock_qty: number | null;
  mrp: number | null;
  sale_price: number | null;
  created_at: string | null;
};
export type OlderStockBatchRow = { variant_id: string; purchase_date: string | null; quantity: number | null };
export type OlderStockGodownRow = { variant_id: string; godown_id: string; qty: number | null };
export type OlderStockGodown = { id: string; name: string | null; godown_type?: string | null };

/** Plain arrays (no Map): the query cache is saved to disk and a Map does not survive it. */
export type OlderStockData = {
  variants: OlderStockVariantRow[];
  batches: OlderStockBatchRow[];
  godownStock: OlderStockGodownRow[];
  godowns: OlderStockGodown[];
};

export type OlderStockPlace = { name: string; qty: number };

export type OlderStockOption = {
  variantId: string;
  barcode: string;
  /** yyyy-mm-dd: first purchase of this barcode still in stock (else when it was made). */
  boughtOn: string;
  ageDays: number;
  /** Days bought before the scanned barcode. */
  olderByDays: number;
  /** Pieces left of this barcode after this bill. */
  stockLeft: number;
  /** Of those, in the shop (Main) — the bill can only sell these. */
  shopQty: number;
  /** In other godowns. */
  places: OlderStockPlace[];
  mrp: number;
  salePrice: number;
};

export type OlderStockLine = {
  id: string;
  productId: string;
  variantId?: string | null;
  size?: string | null;
  color?: string | null;
};

const norm = (v: string | null | undefined) => String(v ?? "").trim().toLowerCase();
const ymd = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : "");
const num = (v: unknown) => Number(v) || 0;

function dayDiff(fromYmd: string, toYmd: string): number {
  const a = Date.parse(`${fromYmd}T00:00:00Z`);
  const b = Date.parse(`${toYmd}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/** When each barcode was bought: its oldest lot still in stock, else its oldest lot. */
export function boughtOnByVariant(batches: readonly OlderStockBatchRow[]): Record<string, string> {
  const inStock: Record<string, string> = {};
  const any: Record<string, string> = {};
  for (const b of batches) {
    const d = ymd(b.purchase_date);
    if (!b.variant_id || !d) continue;
    if (!any[b.variant_id] || d < any[b.variant_id]) any[b.variant_id] = d;
    if (num(b.quantity) > 0 && (!inStock[b.variant_id] || d < inStock[b.variant_id])) inStock[b.variant_id] = d;
  }
  return { ...any, ...inStock };
}

/**
 * Older barcodes of the line's item that still have stock, oldest first.
 * `onBill(variantId)`: pieces of that barcode the bill already takes (less what a saved bill
 * being edited had taken), so stock already used on this bill is not offered again.
 */
export function olderStockForLine(
  line: OlderStockLine,
  data: OlderStockData,
  todayYmd: string,
  onBill: (variantId: string) => number = () => 0,
  bought: Record<string, string> = boughtOnByVariant(data.batches),
): OlderStockOption[] {
  if (!line.variantId || !line.productId) return [];
  const scanned = data.variants.find((v) => v.id === line.variantId);
  const scannedOn = bought[line.variantId] || ymd(scanned?.created_at);
  if (!scannedOn) return [];
  const size = norm(line.size ?? scanned?.size);
  const color = norm(line.color ?? scanned?.color);

  const godownName: Record<string, string> = {};
  for (const g of data.godowns) godownName[g.id] = g.name?.trim() || "Godown";

  const out: OlderStockOption[] = [];
  for (const v of data.variants) {
    if (v.id === line.variantId || v.product_id !== line.productId) continue;
    if (norm(v.size) !== size || norm(v.color) !== color) continue;
    const boughtOn = bought[v.id] || ymd(v.created_at);
    if (!boughtOn || boughtOn >= scannedOn) continue;
    const stockLeft = num(v.stock_qty) - onBill(v.id);
    if (stockLeft <= 0) continue;
    const places: OlderStockPlace[] = data.godownStock
      .filter((g) => g.variant_id === v.id && num(g.qty) > 0)
      .map((g) => ({ name: godownName[g.godown_id] || "Godown", qty: num(g.qty) }));
    const inGodowns = places.reduce((s, p) => s + p.qty, 0);
    out.push({
      variantId: v.id,
      barcode: v.barcode || "",
      boughtOn,
      ageDays: Math.max(0, dayDiff(boughtOn, todayYmd)),
      olderByDays: dayDiff(boughtOn, scannedOn),
      stockLeft,
      shopQty: Math.max(0, Math.min(stockLeft, num(v.stock_qty) - inGodowns - onBill(v.id))),
      places,
      mrp: num(v.mrp),
      salePrice: num(v.sale_price),
    });
  }
  return out.sort((a, b) => (a.boughtOn < b.boughtOn ? -1 : a.boughtOn > b.boughtOn ? 1 : 0));
}

/** Settings → Sale → "Suggest older stock of the same item" (on unless turned off). */
export function isOlderStockHintOn(saleSettings: unknown): boolean {
  return (saleSettings as { sale_older_stock_hint?: unknown } | null)?.sale_older_stock_hint !== false;
}

// The Supabase client: its generated types do not list godown_stock / batch_stock columns used here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = { from: (t: string) => any };
const isMissingTable = (e: unknown) => /does not exist|schema cache|42P01|PGRST20[05]/i.test(String((e as { message?: string; code?: string })?.message ?? "") + String((e as { code?: string })?.code ?? ""));

/** Everything needed for the bill's products: their barcodes, purchase lots and godown stock. */
export async function fetchOlderStockData(
  client: Client,
  orgId: string,
  productIds: readonly string[],
  withGodowns: boolean,
): Promise<OlderStockData> {
  const variants = await fetchInIdBatches<OlderStockVariantRow>(productIds, (batch) =>
    client
      .from("product_variants")
      .select("id, product_id, barcode, size, color, stock_qty, mrp, sale_price, created_at")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .in("product_id", batch)
      .order("id"),
  );
  const ids = variants.map((v) => v.id);
  const batches = await fetchInIdBatches<OlderStockBatchRow>(ids, (batch) =>
    client
      .from("batch_stock")
      .select("variant_id, purchase_date, quantity")
      .in("variant_id", batch)
      .order("id"),
  );
  let godownStock: OlderStockGodownRow[] = [];
  let godowns: OlderStockGodown[] = [];
  if (withGodowns) {
    // Godowns not set up yet (SQL not run): just no places.
    try {
      const withStock = ids.filter((id) => variants.some((v) => v.id === id && num(v.stock_qty) > 0));
      godownStock = await fetchInIdBatches<OlderStockGodownRow>(withStock, (batch) =>
        client
          .from("godown_stock")
          .select("variant_id, godown_id, qty")
          .eq("organization_id", orgId)
          .in("variant_id", batch)
          .order("variant_id"),
      );
      const { data, error } = await client.from("godowns").select("id, name, godown_type").eq("organization_id", orgId);
      if (error) throw error;
      godowns = (data ?? []) as OlderStockGodown[];
    } catch (e) {
      if (!isMissingTable(e)) throw e;
      godownStock = [];
      godowns = [];
    }
  }
  return { variants, batches, godownStock, godowns };
}
