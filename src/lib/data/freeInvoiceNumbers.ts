/**
 * Sale Bill → reuse a free invoice number (Dec 2026). A bill deleted from the middle of the
 * series leaves a gap (INV/26-27/41 deleted while 42… exist); with Settings → Sale "Reuse free
 * invoice numbers" on, a new bill can take that number.
 *
 * Free = a number of the current series, from the series start up to the highest active bill,
 * that no active bill has. Deleted bills do not hold their number (the unique rule covers active
 * bills only), and a bill restored later onto a reused number is renamed (saleRestoreNumber.ts).
 * A deleted bill of that number, when there is one, is shown beside it.
 */
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { planSaleNumberPreview } from "@/utils/saleNumber";

export type FreeInvoiceNumber = {
  number: string;
  sequence: number;
  /** The deleted bill that had this number, if it is still in the Recycle Bin. */
  deleted?: { customerName: string; amount: number; date: string } | null;
};

/** At most this many free numbers are offered (the latest first). */
export const FREE_NUMBERS_SHOWN = 50;

/**
 * Free sequences of a series: from `minSequence` up to (not including) the highest used one,
 * that no active number has. Only numbers written exactly as the series writes them count.
 */
export function findSeriesGaps(
  activeNumbers: readonly string[],
  plan: { minSequence: number; render: (sequence: number) => string },
  limit = FREE_NUMBERS_SHOWN,
): number[] {
  const used = new Set<number>();
  let max = 0;
  for (const raw of activeNumbers) {
    const n = String(raw ?? "").trim();
    const m = n.match(/(\d+)$/);
    if (!m) continue;
    const seq = parseInt(m[1], 10);
    if (!Number.isFinite(seq) || plan.render(seq) !== n) continue;
    used.add(seq);
    if (seq > max) max = seq;
  }
  const out: number[] = [];
  const low = Math.max(1, plan.minSequence);
  for (let s = max - 1; s >= low && out.length < limit; s--) {
    if (!used.has(s)) out.push(s);
  }
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST builder chains
type Db = { from: (table: string) => any };

/** The free invoice numbers of this shop's current Sale Bill series, latest first. */
export async function fetchFreeInvoiceNumbers(
  db: Db,
  orgId: string,
  saleSettings: Parameters<typeof planSaleNumberPreview>[0],
  now: Date = new Date(),
): Promise<FreeInvoiceNumber[]> {
  const plan = planSaleNumberPreview(saleSettings, now);
  const active = await fetchAllRows<{ sale_number: string }>(() =>
    db
      .from("sales")
      .select("sale_number")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .like("sale_number", plan.likePattern)
      .order("id"),
  );
  const gaps = findSeriesGaps(
    active.map((r) => r.sale_number),
    plan,
  );
  if (gaps.length === 0) return [];
  const gapNumbers = gaps.map((s) => plan.render(s));
  type DeletedRow = { sale_number: string; customer_name: string | null; net_amount: number | null; sale_date: string | null };
  const deleted: DeletedRow[] = await fetchInIdBatches<DeletedRow>(
    gapNumbers,
    (batch) =>
      db
        .from("sales")
        .select("id, sale_number, customer_name, net_amount, sale_date")
        .eq("organization_id", orgId)
        .not("deleted_at", "is", null)
        .in("sale_number", batch)
        .order("id"),
    { size: 100 },
  ).catch(() => [] as DeletedRow[]);
  const byNumber = new Map<string, DeletedRow>(deleted.map((d) => [d.sale_number, d] as const));
  return gaps.map((sequence) => {
    const number = plan.render(sequence);
    const d = byNumber.get(number);
    return {
      number,
      sequence,
      deleted: d ? { customerName: d.customer_name || "", amount: Number(d.net_amount) || 0, date: String(d.sale_date || "").slice(0, 10) } : null,
    };
  });
}

/** sale_settings.reuse_invoice_numbers: the Sale Bill offers free numbers. */
export function isInvoiceNumberReuseOn(saleSettings: unknown): boolean {
  return (saleSettings as { reuse_invoice_numbers?: unknown } | null)?.reuse_invoice_numbers === true;
}

/**
 * sale_settings.manual_invoice_number: on a new Sale Bill the Invoice No box can be typed in
 * (e.g. INV/25-26/1945). It starts with the next number of the series; a typed number is saved
 * as written, and a number another active bill already has is refused by the database.
 */
export function isManualInvoiceNumberOn(saleSettings: unknown): boolean {
  return (saleSettings as { manual_invoice_number?: unknown } | null)?.manual_invoice_number === true;
}

/**
 * The number typed for a new bill, or null to use the automatic (or picked free) number.
 * A typed value equal to the next number of the series is the automatic number.
 */
export function typedInvoiceNumberFor(typed: string | null, nextNumber: string): string | null {
  const t = String(typed ?? "").trim();
  if (!t || t === String(nextNumber ?? "").trim()) return null;
  return t;
}
