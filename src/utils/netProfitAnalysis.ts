/**
 * Shared Net Profit Analysis engine.
 * Loads sale + return lines once, then aggregates by any dimension client-side.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  fetchAllSaleItems,
  fetchAllPurchaseItems,
  fetchSaleReturnItemsByIds,
  fetchSaleReturnItemsWithDcFlag,
  fetchProductsByIds,
} from "@/utils/fetchAllRows";
import { resolveEffectiveLineSalesman } from "@/utils/dailySalesmanIncentive";

export type NetProfitFieldDimension =
  | "brand"
  | "category"
  | "style"
  | "size"
  | "color"
  | "hsn"
  | "product_type"
  | "payment_method"
  | "sale_date";

export type NetProfitTab =
  | "supplier-wise"
  | "product-wise"
  | "bill-wise"
  | "date-wise"
  | "customer-wise"
  | "salesman-wise"
  | "field-wise";

export interface ProfitLine {
  qty: number;
  grossSales: number;
  totalDiscounts: number;
  /** Bill-level round-off allocated to this line (± paise rounding). Not part of totalDiscounts. */
  roundOff: number;
  netSales: number;
  totalCOGS: number;
  zeroCostQty: number;
  /** +1 sale line, -1 return line */
  sign: 1 | -1;
  /** Informational return qty (0 on sale lines). Never rolled into itemsSold/profit. */
  returnQty: number;
  /** Informational return ₹ (0 on sale lines). Never rolled into netSales/COGS/profit. */
  returnAmount: number;
  /** Purchase cost of the returned qty (return lines only). Used by the S/R Adjusted view. */
  returnCOGS?: number;
  /** MRP value of the returned qty (return lines only; variant MRP, else the return amount). */
  returnMrp?: number;
  /** Scanned barcode on the bill line, when there is one. */
  barcode?: string | null;
  supplierId: string | null;
  supplierName: string;
  productId: string;
  productName: string;
  brand: string | null;
  category: string | null;
  style: string | null;
  size: string | null;
  color: string | null;
  hsn: string | null;
  productType: string;
  saleId: string | null;
  saleNumber: string | null;
  saleDate: string | null;
  customerId: string | null;
  customerName: string;
  salesman: string | null;
  paymentMethod: string | null;
}

export interface ProfitAggregateRow {
  key: string;
  label: string;
  secondary?: string | null;
  tertiary?: string | null;
  grossSales: number;
  totalDiscounts: number;
  /** Bill-level round-off (± paise rounding), already included in netSales. */
  roundOff: number;
  netSales: number;
  totalCOGS: number;
  grossProfit: number;
  marginPercent: number;
  itemsSold: number;
  zeroCostQty: number;
  /** Units returned in the period (always ≥ 0). Informational only — not netted into itemsSold. */
  qtyReturned: number;
  /** Absolute ₹ of return lines in the period. Informational only — not netted into netSales/profit. */
  returnAmount: number;
  /** Distinct sale bills in the group (set on the date-wise tab only). */
  billCount?: number;
}

export interface ProfitDataset {
  lines: ProfitLine[];
  totals: Omit<ProfitAggregateRow, "key" | "label" | "secondary" | "tertiary">;
}

const BLANK = "(Blank)";

export type SaleRevenueMeta = {
  gross_amount: number;
  /**
   * Σ(line MRP×qty) for allocating header Disc / flat / points.
   * Prefer this over `gross_amount` — Exclusive sales may store gross as MRP+GST.
   */
  mrp_allocation_base?: number;
  /** Item-level discount total on sale header (POS `discount_amount`). */
  discount_amount: number;
  flat_discount_amount: number;
  points_redeemed_amount: number;
  /** Present on sale header; ignored for Net Profit (profit uses original sale only). */
  sale_return_adjust: number;
};

/**
 * Per sale_item revenue.
 * Discounts match POS Disc: header discount_amount + flat + points only (never round-off / SR / negative).
 * Line gross follows MRP×qty. Header discount weights use Σ line MRP (not Exclusive gross+GST).
 * Net follows net_after_discount (incl. round-off). Sale-return adjust is NOT applied here.
 */
export function computeSaleLineRevenue(
  item: {
    quantity: number;
    line_total: number;
    unit_price: number;
    mrp: number;
    discount_percent: number;
    discount_share?: number | null;
    round_off_share?: number | null;
    net_after_discount?: number | null;
    sale_id: string;
  },
  saleMeta: SaleRevenueMeta | undefined,
): { grossLine: number; flatShare: number; roundOffShare: number; netLine: number; lineDiscount: number } {
  const qty = Number(item.quantity) || 0;
  const lineTotal = Number(item.line_total) || 0;
  const unitP = Number(item.unit_price) || 0;
  const mrp = Number(item.mrp) || 0;

  // Line gross = MRP×qty. Fall back to unit / line_total when MRP missing.
  let lineGross = qty * (mrp > 0 ? mrp : unitP);
  if (!(lineGross > 0) && lineTotal !== 0) {
    lineGross = lineTotal;
  }

  // Exclusive sales.gross_amount may be MRP+GST — never use that as allocation base.
  const allocBase =
    (saleMeta?.mrp_allocation_base != null && saleMeta.mrp_allocation_base > 0
      ? saleMeta.mrp_allocation_base
      : saleMeta?.gross_amount) ?? 0;
  const headerItemDisc = Math.max(0, Number(saleMeta?.discount_amount) || 0);
  const headerFlat = Math.max(0, Number(saleMeta?.flat_discount_amount) || 0);
  const headerPoints = Math.max(0, Number(saleMeta?.points_redeemed_amount) || 0);

  // Allocate POS header Disc only — never invent MRP−rate gaps when discount_amount is 0.
  const mrpWeight = allocBase > 0 && lineGross > 0 ? lineGross / allocBase : 0;
  const lineDiscount = headerItemDisc > 0 && mrpWeight > 0 ? headerItemDisc * mrpWeight : 0;

  let flatShare: number;
  if (
    item.discount_share != null &&
    Number.isFinite(Number(item.discount_share)) &&
    Number(item.discount_share) >= 0
  ) {
    flatShare = Number(item.discount_share);
  } else {
    const flatWeight = allocBase > 0 ? Math.max(0, lineTotal) / allocBase : 0;
    flatShare = headerFlat > 0 && flatWeight > 0 ? headerFlat * flatWeight : 0;
  }
  const pointsWeight = allocBase > 0 ? Math.max(0, lineTotal) / allocBase : 0;
  const pointsShare = headerPoints > 0 && pointsWeight > 0 ? headerPoints * pointsWeight : 0;

  const roundOffShare =
    item.round_off_share != null && Number.isFinite(Number(item.round_off_share))
      ? Number(item.round_off_share)
      : 0;

  let netLine: number;
  if (item.net_after_discount != null && Number.isFinite(Number(item.net_after_discount))) {
    netLine = Number(item.net_after_discount);
  } else {
    netLine = lineTotal - flatShare + roundOffShare;
  }
  // Points reduce collectible net (included in POS Disc).
  netLine -= pointsShare;

  return {
    grossLine: lineGross,
    flatShare: flatShare + pointsShare,
    roundOffShare,
    netLine,
    lineDiscount,
  };
}

/** Bill ids per purchase_bills .in() request (URL length + 1000-row cap). */
const PURCHASE_BILL_BATCH = 300;
/** PostgREST returns at most 1000 rows per request. */
const PAGE_SIZE = 1000;

/** Fetch every page of a range-able query (headers for a busy month exceed 1000 rows). */
async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
}

type VariantCostMaps = {
  variantMap: Map<
    string,
    { id: string; pur_price: number | null; product_id: string; mrp?: number | null }
  >;
  variantPurchasePriceMap: Map<string, number>;
  variantToSupplier: Map<string, { id: string | null; name: string }>;
};

async function buildVariantCostMaps(
  organizationId: string,
  variantIds: string[],
): Promise<VariantCostMaps> {
  const variantBatchSize = 500;
  const variantBatches: string[][] = [];
  for (let i = 0; i < variantIds.length; i += variantBatchSize) {
    variantBatches.push(variantIds.slice(i, i + variantBatchSize));
  }
  // Variants and purchase history are independent — fetch them together.
  const [variantBatchResults, purchaseItems] = await Promise.all([
    Promise.all(
      variantBatches.map((batchIds) =>
        supabase
          .from("product_variants")
          .select("id, pur_price, product_id, mrp")
          .eq("organization_id", organizationId)
          .in("id", batchIds)
          .then(({ data }) => data ?? []),
      ),
    ),
    fetchAllPurchaseItems(variantIds),
  ]);
  const allVariants = variantBatchResults.flat();
  const variantMap = new Map(allVariants.map((v) => [v.id, v]));

  const purPriceAccum: Record<string, { total: number; qty: number }> = {};
  purchaseItems?.forEach((pi: any) => {
    if (!pi.sku_id) return;
    if (!purPriceAccum[pi.sku_id]) purPriceAccum[pi.sku_id] = { total: 0, qty: 0 };
    const qty = Number(pi.qty) || 1;
    purPriceAccum[pi.sku_id].total += (Number(pi.pur_price) || 0) * qty;
    purPriceAccum[pi.sku_id].qty += qty;
  });
  const variantPurchasePriceMap = new Map<string, number>();
  Object.entries(purPriceAccum).forEach(([skuId, acc]) => {
    variantPurchasePriceMap.set(skuId, acc.qty > 0 ? acc.total / acc.qty : 0);
  });

  const billIds = [...new Set(purchaseItems?.map((pi) => pi.bill_id).filter(Boolean) || [])];
  // Batched: one .in() with thousands of bill ids made an oversized URL and hit the
  // 1000-row response cap for a busy month.
  const billBatches: string[][] = [];
  for (let i = 0; i < billIds.length; i += PURCHASE_BILL_BATCH) {
    billBatches.push(billIds.slice(i, i + PURCHASE_BILL_BATCH));
  }
  const billBatchResults = await Promise.all(
    billBatches.map((batchIds) =>
      supabase
        .from("purchase_bills")
        .select("id, supplier_id, supplier_name")
        .eq("organization_id", organizationId)
        .in("id", batchIds)
        .then(({ data }) => data ?? []),
    ),
  );
  // Map lookup, not .find() per purchase line (was O(lines × bills) on the main thread).
  const billById = new Map(
    (billBatchResults.flat() as { id: string; supplier_id: string | null; supplier_name: string }[]).map(
      (pb) => [pb.id, pb],
    ),
  );

  const variantToSupplier = new Map<string, { id: string | null; name: string }>();
  purchaseItems?.forEach((pi) => {
    if (!variantToSupplier.has(pi.sku_id)) {
      const bill = billById.get(pi.bill_id);
      if (bill) {
        variantToSupplier.set(pi.sku_id, { id: bill.supplier_id, name: bill.supplier_name });
      }
    }
  });

  return { variantMap, variantPurchasePriceMap, variantToSupplier };
}

function lineCogs(
  qty: number,
  variantId: string | null | undefined,
  productType: string,
  maps: Pick<VariantCostMaps, "variantMap" | "variantPurchasePriceMap">,
): { cogs: number; purPrice: number; isService: boolean } {
  const isService = productType === "service";
  if (isService || !variantId) {
    return { cogs: 0, purPrice: 0, isService };
  }
  const variant = maps.variantMap.get(variantId);
  const purPrice = maps.variantPurchasePriceMap.get(variantId) || variant?.pur_price || 0;
  return { cogs: qty * Number(purPrice || 0), purPrice: Number(purPrice || 0), isService };
}

function displayOrBlank(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  return trimmed || BLANK;
}

/**
 * Same piece attribution as Daily incentive / salesman commission qty:
 * the line's salesman, otherwise the bill header. A blank result stays null
 * so the row groups under (Blank).
 */
export function profitSalesmanName(
  lineSalesman: string | null | undefined,
  headerSalesman: string | null | undefined,
): string | null {
  const name = resolveEffectiveLineSalesman(lineSalesman, headerSalesman);
  return name || null;
}

function dayKey(iso: string | null | undefined): string {
  if (!iso) return BLANK;
  return iso.slice(0, 10);
}

/**
 * Load all profit lines for the period (sales + returns). Call once per Generate.
 */
export async function loadProfitDataset(
  organizationId: string,
  fromDate: string,
  toDate: string,
  options?: { hideDc?: boolean; onlyDc?: boolean },
): Promise<ProfitDataset> {
  // DC User: only DC lines (onlyDc wins over hideDc).
  const onlyDc = options?.onlyDc === true;
  const hideDc = options?.hideDc === true && !onlyDc;
  // Business day is IST — naive date strings would be read as UTC and drop
  // early-morning / late-evening POS bills (e.g. 12:12 AM IST = prior UTC day).
  // Kept inline (same shape as npaTimestampBounds) to avoid an import cycle.
  const fromTimestamp = `${fromDate}T00:00:00.000+05:30`;
  const toTimestamp = `${toDate}T23:59:59.999+05:30`;

  const salesQuery = (from: number, to: number) => supabase
    .from("sales")
    .select(
      "id, sale_number, sale_date, customer_id, customer_name, salesman, payment_method, gross_amount, discount_amount, flat_discount_amount, points_redeemed_amount, sale_return_adjust",
    )
    .eq("organization_id", organizationId)
    .gte("sale_date", fromTimestamp)
    .lte("sale_date", toTimestamp)
    .is("deleted_at", null)
    .eq("is_cancelled", false)
    .or("payment_status.is.null,payment_status.neq.cancelled")
    .or("sale_type.is.null,sale_type.neq.sale_return")
    .order("id")
    .range(from, to);

  const returnsQuery = (from: number, to: number) => supabase
    .from("sale_returns")
    .select(
      "id, linked_sale_id, original_sale_number, customer_id, customer_name, payment_method, return_date, net_amount",
    )
    .eq("organization_id", organizationId)
    .gte("return_date", fromTimestamp)
    .lte("return_date", toTimestamp)
    .is("deleted_at", null)
    .order("id")
    .range(from, to);

  // Paged: a single request stops at 1000 rows, which silently dropped bills from
  // busy months (profit computed on the first 1000 only).
  const [sales, returns] = await Promise.all([
    fetchAllPages(salesQuery),
    fetchAllPages(returnsQuery),
  ]);

  type SaleRow = {
    id: string;
    sale_number: string;
    sale_date: string;
    customer_id: string | null;
    customer_name: string;
    salesman: string | null;
    payment_method: string;
    gross_amount: number;
    discount_amount: number | null;
    flat_discount_amount: number;
    points_redeemed_amount: number | null;
    sale_return_adjust: number | null;
  };

  const saleRows = (sales || []) as SaleRow[];
  const saleById = new Map(saleRows.map((s) => [s.id, s]));
  const saleByNumber = new Map(saleRows.map((s) => [s.sale_number, s]));

  const returnHeaders = (returns || []) as NetProfitReturnHeader[];
  const returnById = new Map(returnHeaders.map((r) => [r.id, r]));

  // Sale lines and return lines are independent — fetch them together.
  const [saleItems, returnItems] = await Promise.all([
    saleRows.length
      ? fetchAllSaleItems(saleRows.map((s) => s.id))
      : Promise.resolve<Awaited<ReturnType<typeof fetchAllSaleItems>>>([]),
    returnHeaders.length
      ? (hideDc || onlyDc ? fetchSaleReturnItemsWithDcFlag : fetchSaleReturnItemsByIds)(
          returnHeaders.map((r) => r.id),
          "return_id, variant_id, product_id, product_name, quantity, line_total, unit_price, size, color, hsn_code, barcode",
        )
      : Promise.resolve<Awaited<ReturnType<typeof fetchSaleReturnItemsByIds>>>([]),
  ]);

  // Amount-only returns (e.g. "Old sale return" from POS S/R Adj) have no item
  // rows; their credit note value still comes off sales in the S/R view.
  const returnIdsWithItems = new Set(returnItems.map((ri: any) => ri.return_id as string));
  // Amount-only returns have no DC line, so a DC User does not see them.
  const amountOnlyReturns = onlyDc
    ? []
    : returnHeaders.filter(
        (r) => !returnIdsWithItems.has(r.id) && Math.abs(Number(r.net_amount) || 0) > 0,
      );

  if (saleItems.length === 0 && returnItems.length === 0 && amountOnlyReturns.length === 0) {
    return { lines: [], totals: sumLines([]) };
  }

  const variantIds = [
    ...new Set([
      ...saleItems.map((si) => si.variant_id).filter(Boolean),
      ...returnItems.map((ri: any) => ri.variant_id).filter(Boolean),
    ]),
  ] as string[];

  const productIds = [
    ...new Set([
      ...saleItems.map((si) => si.product_id).filter(Boolean),
      ...returnItems.map((ri: any) => ri.product_id).filter(Boolean),
    ]),
  ] as string[];

  const maps = await buildVariantCostMaps(organizationId, variantIds);

  // Also collect product ids from variants when line product_id is missing
  variantIds.forEach((vid) => {
    const pid = maps.variantMap.get(vid)?.product_id;
    if (pid && !productIds.includes(pid)) productIds.push(pid);
  });

  const products = await fetchProductsByIds(
    productIds,
    "id, product_name, brand, category, style, product_type, hsn_code, color",
  );
  const productMap = new Map(
    (products || []).map((p: any) => [
      p.id,
      {
        id: p.id as string,
        product_name: (p.product_name as string) || "",
        brand: (p.brand as string | null) ?? null,
        category: (p.category as string | null) ?? null,
        style: (p.style as string | null) ?? null,
        product_type: (p.product_type as string) || "goods",
        hsn_code: (p.hsn_code as string | null) ?? null,
        color: (p.color as string | null) ?? null,
      },
    ]),
  );

  const lines: ProfitLine[] = [];

  const resolveSupplier = (variantId: string | null | undefined, productType: string) => {
    if (variantId && maps.variantToSupplier.has(variantId)) {
      return maps.variantToSupplier.get(variantId)!;
    }
    if (productType === "service") return { id: null as string | null, name: "Services" };
    return { id: null as string | null, name: "Unknown Supplier" };
  };

  // Σ(MRP×qty) per sale — discount weights must not use Exclusive gross (MRP+GST).
  const mrpBaseBySaleId = new Map<string, number>();
  saleItems.forEach((item: any) => {
    const sid = item.sale_id as string;
    const qty = Number(item.quantity) || 0;
    const mrp = Number(item.mrp) || 0;
    const unitP = Number(item.unit_price) || 0;
    const lineTotal = Number(item.line_total) || 0;
    let lineMrp = qty * (mrp > 0 ? mrp : unitP);
    if (!(lineMrp > 0) && lineTotal !== 0) lineMrp = lineTotal;
    mrpBaseBySaleId.set(sid, (mrpBaseBySaleId.get(sid) || 0) + lineMrp);
  });

  saleItems.forEach((item: any) => {
    // DC (No GST) hidden: skip DC lines. The discount base above still counts them, so
    // the other lines keep their own share of a mixed bill's discount.
    if (hideDc && item.is_dc_item === true) return;
    if (onlyDc && item.is_dc_item !== true) return;
    const sale = saleById.get(item.sale_id);
    const variant = maps.variantMap.get(item.variant_id);
    const productId = item.product_id || variant?.product_id || "";
    const product = productMap.get(productId);
    const productType = product?.product_type || "goods";
    const isService = productType === "service";

    const qty = Number(item.quantity) || 0;
    const lineTotal = Number(item.line_total) || 0;
    if (qty === 0 && lineTotal === 0) return;

    const meta: SaleRevenueMeta | undefined = sale
      ? {
          gross_amount: Number(sale.gross_amount) || 0,
          mrp_allocation_base: mrpBaseBySaleId.get(item.sale_id) || 0,
          discount_amount: Number(sale.discount_amount) || 0,
          flat_discount_amount: Number(sale.flat_discount_amount) || 0,
          points_redeemed_amount: Number(sale.points_redeemed_amount) || 0,
          sale_return_adjust: Number(sale.sale_return_adjust) || 0,
        }
      : undefined;
    const { grossLine, flatShare, roundOffShare, netLine, lineDiscount } = computeSaleLineRevenue(
      item,
      meta,
    );
    const { cogs, purPrice } = lineCogs(qty, item.variant_id, productType, maps);
    const supplier = resolveSupplier(item.variant_id, productType);

    // Original sale only — do not allocate sale_return_adjust into profit.
    lines.push({
      qty,
      grossSales: grossLine,
      totalDiscounts: Math.max(0, lineDiscount + flatShare),
      roundOff: roundOffShare,
      netSales: netLine,
      totalCOGS: cogs,
      zeroCostQty: !isService && purPrice === 0 && qty > 0 ? qty : 0,
      sign: 1,
      returnQty: 0,
      returnAmount: 0,
      barcode: item.barcode ?? null,
      supplierId: supplier.id,
      supplierName: supplier.name,
      productId: productId || item.product_name || "unknown",
      productName:
        item.product_name || product?.product_name || (isService ? "Service" : "Unknown Product"),
      brand: product?.brand ?? null,
      category: product?.category ?? null,
      style: product?.style ?? null,
      size: item.size ?? null,
      color: item.color ?? product?.color ?? null,
      hsn: item.hsn_code ?? product?.hsn_code ?? null,
      productType,
      saleId: sale?.id ?? item.sale_id ?? null,
      saleNumber: sale?.sale_number ?? null,
      saleDate: sale?.sale_date ?? null,
      customerId: sale?.customer_id ?? null,
      customerName: sale?.customer_name || "Walk-in",
      salesman: profitSalesmanName(item.salesman, sale?.salesman),
      paymentMethod: sale?.payment_method ?? null,
    });
  });

  returnItems.forEach((item: any) => {
    if (hideDc && item.is_dc_item === true) return;
    if (onlyDc && item.is_dc_item !== true) return;
    const ret = returnById.get(item.return_id);
    const linkedSale =
      (ret?.linked_sale_id && saleById.get(ret.linked_sale_id)) ||
      (ret?.original_sale_number && saleByNumber.get(ret.original_sale_number)) ||
      null;

    const variant = maps.variantMap.get(item.variant_id);
    const productId = item.product_id || variant?.product_id || "";
    const product = productMap.get(productId);
    const productType = product?.product_type || "goods";
    const isService = productType === "service";

    const qty = Number(item.quantity) || 0;
    const lineTotal = Number(item.line_total) || 0;
    if (qty === 0 && lineTotal === 0) return;

    const { cogs } = lineCogs(qty, item.variant_id, productType, maps);
    const supplier = resolveSupplier(item.variant_id, productType);
    const variantMrp = Number(variant?.mrp) || 0;
    const returnMrp = variantMrp > 0 ? Math.abs(qty) * variantMrp : Math.abs(lineTotal);

    // Returns are informational only — never reverse revenue/COGS in profit math.
    lines.push({
      qty: 0,
      grossSales: 0,
      totalDiscounts: 0,
      roundOff: 0,
      netSales: 0,
      totalCOGS: 0,
      zeroCostQty: 0,
      sign: -1,
      returnQty: qty,
      returnAmount: Math.abs(lineTotal),
      returnCOGS: cogs,
      returnMrp,
      barcode: item.barcode ?? null,
      supplierId: supplier.id,
      supplierName: supplier.name,
      productId: productId || item.product_name || "unknown",
      productName:
        item.product_name || product?.product_name || (isService ? "Service" : "Unknown Product"),
      brand: product?.brand ?? null,
      category: product?.category ?? null,
      style: product?.style ?? null,
      size: item.size ?? null,
      color: item.color ?? product?.color ?? null,
      hsn: item.hsn_code ?? product?.hsn_code ?? null,
      productType,
      saleId: linkedSale?.id ?? ret?.linked_sale_id ?? null,
      saleNumber: linkedSale?.sale_number ?? ret?.original_sale_number ?? "Unlinked Return",
      saleDate: linkedSale?.sale_date ?? ret?.return_date ?? null,
      customerId: ret?.customer_id ?? linkedSale?.customer_id ?? null,
      customerName: ret?.customer_name || linkedSale?.customer_name || "Walk-in",
      salesman: linkedSale?.salesman ?? null,
      paymentMethod: ret?.payment_method ?? linkedSale?.payment_method ?? null,
    });
  });

  amountOnlyReturns.forEach((ret) => {
    const linkedSale =
      (ret.linked_sale_id && saleById.get(ret.linked_sale_id)) ||
      (ret.original_sale_number && saleByNumber.get(ret.original_sale_number)) ||
      null;
    lines.push(amountOnlyReturnLine(ret, linkedSale));
  });

  const totals = sumLines(lines);
  return { lines, totals };
}

export type NetProfitReturnHeader = {
  id: string;
  linked_sale_id: string | null;
  original_sale_number: string | null;
  customer_id: string | null;
  customer_name: string;
  payment_method: string | null;
  return_date: string;
  net_amount?: number | null;
};

export const AMOUNT_ONLY_RETURN_LABEL = "Return without items";

/** Return line for a sale return saved as an amount only (no item rows). No stock, so no COGS. */
export function amountOnlyReturnLine(
  ret: NetProfitReturnHeader,
  linkedSale: {
    id: string;
    sale_number: string;
    sale_date: string;
    customer_id: string | null;
    customer_name: string;
    salesman: string | null;
    payment_method: string;
  } | null,
): ProfitLine {
  return {
    qty: 0,
    grossSales: 0,
    totalDiscounts: 0,
    roundOff: 0,
    netSales: 0,
    totalCOGS: 0,
    zeroCostQty: 0,
    sign: -1,
    returnQty: 0,
    returnAmount: Math.abs(Number(ret.net_amount) || 0),
    returnCOGS: 0,
    supplierId: null,
    supplierName: AMOUNT_ONLY_RETURN_LABEL,
    productId: "amount-only-return",
    productName: AMOUNT_ONLY_RETURN_LABEL,
    brand: null,
    category: null,
    style: null,
    size: null,
    color: null,
    hsn: null,
    productType: "goods",
    saleId: linkedSale?.id ?? ret.linked_sale_id ?? null,
    saleNumber: linkedSale?.sale_number ?? ret.original_sale_number ?? "Unlinked Return",
    saleDate: linkedSale?.sale_date ?? ret.return_date ?? null,
    customerId: ret.customer_id ?? linkedSale?.customer_id ?? null,
    customerName: ret.customer_name || linkedSale?.customer_name || "Walk-in",
    salesman: linkedSale?.salesman ?? null,
    paymentMethod: ret.payment_method ?? linkedSale?.payment_method ?? null,
  };
}

/**
 * "S/R Adjusted" view: returns in the period come off sales, and the returned
 * goods' cost comes off COGS (they go back to stock). The default view keeps
 * returns informational only.
 */
export function applySrAdjusted(lines: ProfitLine[]): ProfitLine[] {
  return lines.map((line) =>
    line.sign === -1
      ? {
          ...line,
          netSales: -line.returnAmount,
          totalCOGS: -(line.returnCOGS ?? 0),
        }
      : line,
  );
}

export function sumLines(lines: ProfitLine[]): ProfitDataset["totals"] {
  const acc = {
    grossSales: 0,
    totalDiscounts: 0,
    roundOff: 0,
    netSales: 0,
    totalCOGS: 0,
    itemsSold: 0,
    zeroCostQty: 0,
    qtyReturned: 0,
    returnAmount: 0,
  };
  for (const line of lines) {
    // Sale lines carry profit fields; return lines contribute only returnQty/returnAmount.
    acc.grossSales += line.grossSales;
    acc.totalDiscounts += line.totalDiscounts;
    acc.roundOff += line.roundOff;
    acc.netSales += line.netSales;
    acc.totalCOGS += line.totalCOGS;
    acc.itemsSold += line.qty;
    acc.zeroCostQty += line.zeroCostQty;
    acc.qtyReturned += line.returnQty;
    acc.returnAmount += line.returnAmount;
  }
  const grossProfit = acc.netSales - acc.totalCOGS;
  return {
    ...acc,
    grossProfit,
    marginPercent: acc.netSales !== 0 ? (grossProfit / acc.netSales) * 100 : 0,
  };
}

export function aggregateBy(
  lines: ProfitLine[],
  getGroup: (line: ProfitLine) => { key: string; label: string; secondary?: string | null; tertiary?: string | null },
): ProfitAggregateRow[] {
  const map = new Map<string, ProfitAggregateRow>();

  for (const line of lines) {
    const { key, label, secondary, tertiary } = getGroup(line);
    let row = map.get(key);
    if (!row) {
      row = {
        key,
        label,
        secondary: secondary ?? null,
        tertiary: tertiary ?? null,
        grossSales: 0,
        totalDiscounts: 0,
        roundOff: 0,
        netSales: 0,
        totalCOGS: 0,
        grossProfit: 0,
        marginPercent: 0,
        itemsSold: 0,
        zeroCostQty: 0,
        qtyReturned: 0,
        returnAmount: 0,
      };
      map.set(key, row);
    }
    row.grossSales += line.grossSales;
    row.totalDiscounts += line.totalDiscounts;
    row.roundOff += line.roundOff;
    row.netSales += line.netSales;
    row.totalCOGS += line.totalCOGS;
    row.itemsSold += line.qty;
    row.zeroCostQty += line.zeroCostQty;
    row.qtyReturned += line.returnQty;
    row.returnAmount += line.returnAmount;
  }

  const result: ProfitAggregateRow[] = [];
  map.forEach((row) => {
    // Return-only groups stay visible with ₹0 profit impact; returnAmount is informational.
    row.grossProfit = row.netSales - row.totalCOGS;
    row.marginPercent = row.netSales !== 0 ? (row.grossProfit / row.netSales) * 100 : 0;
    result.push(row);
  });
  result.sort((a, b) => b.grossProfit - a.grossProfit);
  return result;
}

export function aggregateForTab(
  lines: ProfitLine[],
  tab: NetProfitTab,
  fieldDimension: NetProfitFieldDimension = "brand",
): ProfitAggregateRow[] {
  switch (tab) {
    case "supplier-wise":
      return aggregateBy(lines, (l) => ({
        key: l.supplierId || l.supplierName,
        label: l.supplierName,
      }));
    case "product-wise":
      return aggregateBy(lines, (l) => ({
        key: l.productId || l.productName,
        label: l.productName,
        secondary: l.brand,
        tertiary: l.category,
      }));
    case "bill-wise":
      return aggregateBy(lines, (l) => ({
        key: l.saleId || l.saleNumber || "unknown-bill",
        label: l.saleNumber || BLANK,
        secondary: dayKey(l.saleDate),
        tertiary: l.customerName,
      }));
    case "date-wise": {
      // One row per calendar day — that day's totals across all bills and products.
      const rows = aggregateBy(lines, (l) => {
        const date = dayKey(l.saleDate);
        return { key: date, label: date, secondary: date };
      });
      const billsByDay = new Map<string, Set<string>>();
      for (const l of lines) {
        if (l.sign === -1) continue;
        const bill = l.saleId || l.saleNumber;
        if (!bill) continue;
        const date = dayKey(l.saleDate);
        let set = billsByDay.get(date);
        if (!set) billsByDay.set(date, (set = new Set()));
        set.add(bill);
      }
      for (const row of rows) row.billCount = billsByDay.get(row.key)?.size ?? 0;
      rows.sort((a, b) => b.key.localeCompare(a.key));
      return rows;
    }
    case "customer-wise":
      return aggregateBy(lines, (l) => ({
        key: l.customerId || l.customerName || "walk-in",
        label: displayOrBlank(l.customerName),
      }));
    case "salesman-wise":
      return aggregateBy(lines, (l) => ({
        key: (l.salesman || BLANK).trim() || BLANK,
        label: displayOrBlank(l.salesman),
      }));
    case "field-wise":
      return aggregateBy(lines, (l) => {
        const value = fieldValue(l, fieldDimension);
        return { key: `${fieldDimension}:${value}`, label: value };
      });
    default:
      return [];
  }
}

function fieldValue(line: ProfitLine, dim: NetProfitFieldDimension): string {
  switch (dim) {
    case "brand":
      return displayOrBlank(line.brand);
    case "category":
      return displayOrBlank(line.category);
    case "style":
      return displayOrBlank(line.style);
    case "size":
      return displayOrBlank(line.size);
    case "color":
      return displayOrBlank(line.color);
    case "hsn":
      return displayOrBlank(line.hsn);
    case "product_type":
      return displayOrBlank(line.productType);
    case "payment_method":
      return displayOrBlank(line.paymentMethod);
    case "sale_date":
      return dayKey(line.saleDate);
    default:
      return BLANK;
  }
}

export function sumAggregates(rows: ProfitAggregateRow[]): ProfitDataset["totals"] {
  const acc = {
    grossSales: 0,
    totalDiscounts: 0,
    roundOff: 0,
    netSales: 0,
    totalCOGS: 0,
    itemsSold: 0,
    zeroCostQty: 0,
    qtyReturned: 0,
    returnAmount: 0,
  };
  for (const row of rows) {
    acc.grossSales += row.grossSales;
    acc.totalDiscounts += row.totalDiscounts;
    acc.roundOff += row.roundOff;
    acc.netSales += row.netSales;
    acc.totalCOGS += row.totalCOGS;
    acc.itemsSold += row.itemsSold;
    acc.zeroCostQty += row.zeroCostQty;
    acc.qtyReturned += row.qtyReturned;
    acc.returnAmount += row.returnAmount;
  }
  const grossProfit = acc.netSales - acc.totalCOGS;
  return {
    ...acc,
    grossProfit,
    marginPercent: acc.netSales !== 0 ? (grossProfit / acc.netSales) * 100 : 0,
  };
}

export function rowsHaveReturns(rows: { qtyReturned: number; returnAmount?: number }[]): boolean {
  return rows.some((r) => (Number(r.qtyReturned) || 0) > 0 || (Number(r.returnAmount) || 0) > 0);
}

export const FIELD_DIMENSION_OPTIONS: {
  value: NetProfitFieldDimension;
  labelKey?: "brand" | "category" | "style" | "color" | "hsn_code";
  fallbackLabel: string;
}[] = [
  { value: "brand", labelKey: "brand", fallbackLabel: "Brand" },
  { value: "category", labelKey: "category", fallbackLabel: "Category" },
  { value: "style", labelKey: "style", fallbackLabel: "Style" },
  { value: "size", fallbackLabel: "Size" },
  { value: "color", labelKey: "color", fallbackLabel: "Color" },
  { value: "hsn", labelKey: "hsn_code", fallbackLabel: "HSN" },
  { value: "product_type", fallbackLabel: "Product Type" },
  { value: "payment_method", fallbackLabel: "Payment Method" },
  { value: "sale_date", fallbackLabel: "Sale Date" },
];
