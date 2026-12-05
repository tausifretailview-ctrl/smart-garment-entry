import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { CUSTOMER_PRINT_COLUMNS, readCustomerPrintDetails, type CustomerPrintDetails } from "@/lib/customerPrintDetails";
import { resolveCnAdjustDateForSale } from "@/utils/customerAuditBundle";
import { mapSaleFinancerDetailsForInvoice } from "@/utils/saleFinancerDetailsForInvoice";

/**
 * Sale Bill dashboard → tick bills → Print. Each bill used to fetch its own lines, their
 * products, its customer and its finance details one after another (4-5 round trips per bill,
 * bill after bill), so 20 bills waited for ~100 requests in a row. Here every ticked bill is
 * loaded together in a few batched reads; the bills are then drawn as before. The result per
 * bill is what `ensureSaleItems` in SalesInvoiceDashboard.tsx makes for one bill.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- dashboard rows are untyped (as in the dashboard) */
type Invoice = Record<string, any> & { id: string };

type Row = Record<string, any>;

const byId = (q: { order: (c: string) => unknown }) => q.order("id") as never;

export type BulkPrintData = {
  invoices: Invoice[];
  /** "Print on bill" details per customer id (to prime the invoice's own lookup); null when unreadable. */
  customerPrint: Map<string, CustomerPrintDetails> | null;
};

export async function loadBulkPrintInvoices(organizationId: string, rows: readonly Invoice[]): Promise<BulkPrintData> {
  const needsItems = rows.filter((r) => !r.sale_items || r.sale_items.length === 0).map((r) => r.id);
  const customerIds = [...new Set(rows.map((r) => r.customer_id).filter(Boolean) as string[])];
  const needsFinancer = rows.filter((r) => !r.financerDetails).map((r) => r.id);
  const needsCn = rows
    .filter((r) => Number(r.sale_return_adjust || 0) > 0.005 && !r.cn_adjust_date)
    .map((r) => r.id);

  const itemsPromise = (async () => {
    const items = await fetchInIdBatches<Row>(needsItems, (batch) =>
      byId(supabase.from("sale_items").select("*").in("sale_id", batch).is("deleted_at", null)),
    );
    const productIds = [...new Set(items.map((i) => i.product_id).filter(Boolean) as string[])];
    const products = await fetchInIdBatches<Row>(productIds, (batch) =>
      byId(supabase.from("products").select("id, brand, color, style").in("id", batch)),
    ).catch(() => [] as Row[]); // as before: lines print without brand / colour / style
    const productMap = new Map(products.map((p) => [p.id, p]));
    const bySale = new Map<string, Row[]>();
    for (const item of items) {
      const list = bySale.get(item.sale_id) ?? [];
      list.push({ ...item, products: productMap.get(item.product_id) ?? null });
      bySale.set(item.sale_id, list);
    }
    // The bill's line order (as the single-bill print: oldest line first).
    for (const list of bySale.values()) {
      list.sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || String(a.id).localeCompare(String(b.id)));
    }
    return bySale;
  })();

  const customersPromise = (async (): Promise<{ rows: Row[]; withPrint: boolean }> => {
    if (customerIds.length === 0) return { rows: [], withPrint: true };
    const read = (cols: string) =>
      fetchInIdBatches<Row>(customerIds, (batch) =>
        byId(supabase.from("customers").select(cols).eq("organization_id", organizationId).in("id", batch)),
      );
    try {
      return { rows: await read(`id, gst_number, transport_details, points_balance, ${CUSTOMER_PRINT_COLUMNS}`), withPrint: true };
    } catch {
      // A database without the print columns: the bill prints its own name and address.
      return { rows: await read("id, gst_number, transport_details, points_balance").catch(() => []), withPrint: false };
    }
  })();

  const financerPromise = fetchInIdBatches<Row>(needsFinancer, (batch) =>
    byId(supabase.from("sale_financer_details").select("*").eq("organization_id", organizationId).in("sale_id", batch)),
  ).catch(() => [] as Row[]);

  const cnPromise = needsCn.length
    ? Promise.all([
        fetchInIdBatches<Row>(needsCn, (batch) =>
          byId(
            supabase
              .from("voucher_entries")
              .select("id, reference_id, voucher_date, voucher_type, payment_method, description")
              .in("reference_id", batch)
              .eq("voucher_type", "receipt")
              .is("deleted_at", null),
          ),
        ),
        fetchInIdBatches<Row>(needsCn, (batch) =>
          byId(supabase.from("sale_returns").select("id, linked_sale_id, return_date").in("linked_sale_id", batch).is("deleted_at", null)),
        ),
      ]).catch(() => [[], []] as [Row[], Row[]])
    : Promise.resolve([[], []] as [Row[], Row[]]);

  const [itemsBySale, customers, financerRows, [cnVouchers, cnReturns]] = await Promise.all([
    itemsPromise,
    customersPromise,
    financerPromise,
    cnPromise,
  ]);

  const customerById = new Map(customers.rows.map((c) => [c.id, c]));
  const financerBySale = new Map<string, Row[]>();
  for (const f of financerRows) financerBySale.set(f.sale_id, [...(financerBySale.get(f.sale_id) ?? []), f]);

  const invoices = rows.map((invoice) => {
    const out: Invoice = { ...invoice };
    if (needsItems.includes(invoice.id)) out.sale_items = itemsBySale.get(invoice.id) ?? [];
    const customer = invoice.customer_id ? customerById.get(invoice.customer_id) : undefined;
    if (customer && (!invoice.customers?.gst_number || invoice.customers?.points_balance == null)) {
      out.customers = {
        ...(invoice.customers || {}),
        gst_number: customer.gst_number,
        transport_details: customer.transport_details,
        points_balance: customer.points_balance,
      };
    }
    if (!invoice.financerDetails) {
      // One row per bill (the single-bill read gave none when there were more).
      const fin = financerBySale.get(invoice.id);
      out.financerDetails = fin?.length === 1 ? mapSaleFinancerDetailsForInvoice(fin[0]) ?? undefined : undefined;
    }
    if (needsCn.includes(invoice.id)) {
      out.cn_adjust_date = resolveCnAdjustDateForSale(invoice.id, cnVouchers, cnReturns);
    }
    return out;
  });

  const customerPrint = customers.withPrint
    ? new Map(customers.rows.map((c) => [c.id as string, readCustomerPrintDetails(c)]))
    : null;
  return { invoices, customerPrint };
}
