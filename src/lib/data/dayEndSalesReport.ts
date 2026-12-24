/**
 * Loads one shop's Day-End Sales Report (src/utils/dayEndSalesReport.ts) for one day: the day's
 * bills with their payment modes (same split as Account Tally / Cashier Report), sale returns,
 * receipts and payments, the Account Tally close of the day and of the day before (Day End /
 * Day Begin), and the financial year's sale lines for the category and month / year blocks.
 * Read only.
 */
import { supabase } from "@/integrations/supabase/client";
import { fetchAllSalesWithFilters } from "@/utils/fetchAllRows";
import { vouchersWithReceiptsForDcView } from "@/utils/dcReceiptShare";
import { aggregateCashTallyDrawerFlows, resolveCashTallyPaymentMode } from "@/utils/cashTallyExpectedDrawer";
import { cashierSaleReturnRefundMode } from "@/utils/cashierSaleReturnRefunds";
import { parseAccountTallyData } from "@/utils/accountTally";
import { loadProfitDataset } from "@/utils/netProfitAnalysis";
import { localDayBounds } from "@/lib/localDayBounds";
import { fetchPointsBySale } from "@/lib/data/dayPoints";
import { fetchAllRows, fetchInIdBatches, type RangeQuery } from "@/lib/data/fetchInIdBatches";
import {
  financialYearStart,
  istYmd,
  type DayEndBill,
  type DayEndInput,
  type DayEndLine,
  type DayEndReturn,
  type DayEndVoucher,
} from "@/utils/dayEndSalesReport";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- generated types lack some columns
const db = supabase as any;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

export type DayEndLoadOptions = {
  organizationId: string;
  date: string;
  shopName: string;
  branchCode: string;
  gstin: string;
  hideDc?: boolean;
  onlyDc?: boolean;
  /** Login name of a user id ("" when not known). */
  userName: (userId: string | null | undefined) => string;
};

type SaleRow = Record<string, unknown> & { id: string };

export async function loadDayEndReportInput(o: DayEndLoadOptions): Promise<DayEndInput> {
  const { organizationId: orgId, date } = o;
  const { startIso, endIso } = localDayBounds(date, date);
  const fyStart = financialYearStart(date);
  const dcView = { hideDc: o.hideDc, onlyDc: o.onlyDc };

  const [sales, vouchers, advances, returns, advanceRefunds, snapshot, previous, dataset, fyReturns] = await Promise.all([
    fetchAllSalesWithFilters(orgId, { startDate: startIso, endDate: endIso, ...dcView }) as Promise<SaleRow[]>,
    (async () => {
      const { data, error } = await db
        .from("voucher_entries")
        .select("id, voucher_number, voucher_date, voucher_type, total_amount, discount_amount, description, reference_type, reference_id, category, payment_method")
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .eq("voucher_date", date);
      if (error) throw error;
      return vouchersWithReceiptsForDcView(supabase, data || [], dcView);
    })(),
    (async () => {
      const { data, error } = await db
        .from("customer_advances")
        // customer_advances has no customer_name: asking for it failed the whole report (Dec 2026).
        .select("id, advance_number, amount, payment_method, advance_date, description")
        .eq("organization_id", orgId)
        .eq("advance_date", date);
      if (error) throw error;
      return (data || []) as Record<string, unknown>[];
    })(),
    (async () => {
      const { data, error } = await db
        .from("sale_returns")
        .select("id, return_number, net_amount, return_date, created_at, customer_name, refund_type, payment_method")
        .eq("organization_id", orgId)
        .eq("return_date", date)
        .is("deleted_at", null);
      if (error) return [];
      return (data || []) as Record<string, unknown>[];
    })(),
    (async () => {
      const { data, error } = await db
        .from("advance_refunds")
        .select("id, refund_amount, payment_method, refund_date")
        .eq("organization_id", orgId)
        .eq("refund_date", date);
      if (error) return [];
      return (data || []) as Record<string, unknown>[];
    })(),
    (async () => {
      const { data } = await db
        .from("daily_tally_snapshot")
        .select("tally_date, opening_cash, expected_cash, physical_cash, difference_amount, leave_in_drawer, deposit_to_bank, handover_to_owner, denomination_data")
        .eq("organization_id", orgId)
        .eq("tally_date", date)
        .maybeSingle();
      return (data ?? null) as Record<string, unknown> | null;
    })(),
    (async () => {
      const { data } = await db
        .from("daily_tally_snapshot")
        .select("tally_date, denomination_data")
        .eq("organization_id", orgId)
        .lt("tally_date", date)
        .order("tally_date", { ascending: false })
        .limit(1)
        .maybeSingle();
      return (data ?? null) as Record<string, unknown> | null;
    })(),
    loadProfitDataset(orgId, fyStart, date, dcView),
    fetchAllRows<{ id: string; return_date: string; net_amount: number }>(
      () =>
        db
          .from("sale_returns")
          .select("id, return_date, net_amount")
          .eq("organization_id", orgId)
          .gte("return_date", fyStart)
          .lte("return_date", date)
          .is("deleted_at", null)
          .order("id") as RangeQuery<{ id: string; return_date: string; net_amount: number }>,
    ).catch(() => []),
  ]);

  // Who billed and on which counter (not in the shared sales select).
  type Biller = { id: string; created_by: string | null; pos_counter: string | null };
  const billers: Biller[] = await fetchInIdBatches<Biller>(
    sales.map((s) => s.id),
    (ids) => db.from("sales").select("id, created_by, pos_counter").in("id", ids).order("id"),
  ).catch((): Biller[] => []);
  const billerById = new Map(billers.map((b) => [b.id, b]));

  // Loyalty points each bill gave / used (customer_points_history, edits included). Shops without
  // points have no rows; a failed read leaves the points out instead of failing the report.
  const pointsById = await fetchPointsBySale(db, orgId, sales.map((s) => s.id)).catch(
    () => new Map<string, { earn: number; redeem: number }>(),
  );

  const isHold = (s: SaleRow) =>
    s.payment_status === "hold" || (s.payment_status === "pending" && String(s.sale_number || "").startsWith("Hold/"));
  const billRows = sales.filter((s) => !isHold(s) && s.sale_type !== "sale_return");
  const receiptVouchers = (vouchers as Record<string, unknown>[]).filter(
    (v) => String(v.voucher_type || "").toLowerCase() === "receipt",
  );

  const bills: DayEndBill[] = billRows.map((s) => {
    // Same mode split as Account Tally, one bill at a time.
    const own = receiptVouchers.filter((v) => v.reference_id === s.id);
    const f = aggregateCashTallyDrawerFlows({
      sales: [s as never],
      vouchers: own as never,
      advances: [],
      saleReturns: [],
      advanceRefunds: [],
    });
    const part = s.sale_type === "pos" ? f.posSales : f.invoiceSales;
    const total = r2(num(s.net_amount));
    const paid = part.cash + part.card + part.upi;
    // A sale return / credit note adjusted on the bill is not money still owed (udhaar).
    const srAdjust = r2(num(s.sale_return_adjust));
    const biller = billerById.get(s.id);
    return {
      id: s.id,
      number: String(s.sale_number ?? ""),
      at: String(s.sale_date ?? ""),
      cashier: o.userName(biller?.created_by) || "User",
      counter: String(biller?.pos_counter ?? "").trim(),
      customer: String(s.customer_name || "Walk-in"),
      saleType: String(s.sale_type || "pos"),
      cash: r2(part.cash),
      card: r2(part.card),
      upi: r2(part.upi),
      credit: r2(Math.max(0, total - paid - srAdjust)),
      total,
      srAdjust,
      pointsIssued: r2(Math.max(0, pointsById.get(s.id)?.earn ?? 0)),
      pointsRedeemed: r2(Math.max(0, pointsById.get(s.id)?.redeem ?? 0)),
      pointsValue: r2(Math.max(0, num(s.points_redeemed_amount))),
    };
  });

  const dayReturns: DayEndReturn[] = returns.map((r) => ({
    number: String(r.return_number || ""),
    at: String(r.created_at || r.return_date || ""),
    customer: String(r.customer_name || "Walk-in"),
    refundType: String(r.refund_type || ""),
    mode: cashierSaleReturnRefundMode(r as never),
    amount: r2(num(r.net_amount)),
  }));

  const flows = aggregateCashTallyDrawerFlows({
    sales: sales as never,
    vouchers: vouchers as never,
    advances: advances as never,
    saleReturns: returns as never,
    advanceRefunds: advanceRefunds as never,
  });

  // Other receipts / payments listed in the detailed print (payments of today's bills left out).
  const todayIds = new Set(sales.map((s) => s.id));
  const voucherList: DayEndVoucher[] = [];
  for (const v of vouchers as Record<string, unknown>[]) {
    const type = String(v.voucher_type || "").toLowerCase();
    const amount = num(v.total_amount);
    if (amount <= 0) continue;
    const mode = resolveCashTallyPaymentMode(v.payment_method as string, String(v.description || ""));
    const label = String(v.description || v.category || v.reference_type || "");
    if (type === "receipt") {
      if (v.reference_id && todayIds.has(String(v.reference_id))) continue;
      voucherList.push({ kind: "receipt", number: String(v.voucher_number || ""), label, mode, amount });
    } else if (
      type === "expense" ||
      v.category === "expense" ||
      (type === "payment" && (v.reference_type === "supplier" || v.reference_type === "employee"))
    ) {
      voucherList.push({ kind: "payment", number: String(v.voucher_number || ""), label, mode, amount });
    }
  }
  for (const a of advances) {
    voucherList.push({
      kind: "receipt",
      number: String(a.advance_number || ""),
      label: `Advance${a.description ? ` · ${a.description}` : ""}`,
      mode: resolveCashTallyPaymentMode(a.payment_method as string, ""),
      amount: num(a.amount),
    });
  }

  const lines: DayEndLine[] = dataset.lines
    .filter((l) => l.sign === 1)
    .map((l) => ({
      saleId: l.saleId ?? l.saleNumber ?? "",
      ymd: istYmd(l.saleDate),
      category: l.category ?? "",
      net: l.netSales,
      roundOff: l.roundOff,
      qty: l.qty,
    }));

  const closeMeta = snapshot ? parseAccountTallyData(snapshot.denomination_data).meta : null;
  const prevMeta = previous ? parseAccountTallyData(previous.denomination_data).meta : null;
  const counted = num(snapshot?.physical_cash);
  const toBank = num(snapshot?.deposit_to_bank);
  const closing = num(snapshot?.leave_in_drawer);

  return {
    shopName: o.shopName,
    branchCode: o.branchCode,
    gstin: o.gstin,
    date,
    printedAt: new Date(),
    dayBegin: prevMeta?.closedAt ? { by: prevMeta.closedBy || "", at: prevMeta.closedAt } : null,
    dayEnd: closeMeta?.closedAt ? { by: closeMeta.closedBy || "", at: closeMeta.closedAt } : null,
    bills,
    returns: dayReturns,
    flows,
    vouchers: voucherList,
    lines,
    periodReturns: fyReturns.map((r) => ({ ymd: istYmd(r.return_date), amount: num(r.net_amount) })),
    drawer: snapshot
      ? {
          opening: num(snapshot.opening_cash),
          expected: num(snapshot.expected_cash),
          counted,
          difference: r2(counted - num(snapshot.expected_cash)),
          toOwner: Math.max(0, r2(counted - closing - toBank)),
          toBank,
          closing,
          shortReason: String(closeMeta?.shortReason ?? "").trim(),
        }
      : null,
  };
}
