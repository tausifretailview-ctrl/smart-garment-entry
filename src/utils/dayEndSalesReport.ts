/**
 * Day-End Sales Report (Dec 2026, Patel R Choice: the "Day-End Sales Report ... For
 * Category-Wise" of their old software, printed in every shop after the day is closed).
 *
 * Same blocks, rows and columns as that print:
 *  1. Header: shop (branch code), report date, Day Begin / Day End by user and time, printed on.
 *  2. Payment summary per counter / cashier: Cash, Credit/Debit Card, UPI, Total, bills.
 *  3. Branch row: Cr.Note (prev / today), Ret. unadj / other, Sale-Ret cash / other, Return
 *     total, Cr/W.Sale, POS total, Net sales, Other receipt, Other payment, Prv CH refund.
 *  4. Payment type net total (sales less refunds, by mode).
 *  5. Category-wise: Date total, % tot, Month total, % tot, Year total, round off, gross amount,
 *     sale amount (POS).
 *  6. Foot falls and conversion ratio (the app counts no visitors: bills are used, so 100 %).
 *  7. Month to date / year to date: bills, sales, sale return, net sales, average net per day,
 *     average bills per day, average qty per bill, average amount per bill.
 *  8. Signatures: Clerk / Supervisor, Branch Manager, Auditor.
 * The detailed version adds the bill list, the return list, other receipts / payments, the
 * category quantities and the cash drawer of the Account Tally close.
 *
 * Pure: the page loads the rows (src/lib/data/dayEndSalesReport.ts) and this builds and prints.
 */
import type { CashTallyDrawerFlows } from "@/utils/cashTallyExpectedDrawer";

export type DayEndBill = {
  id: string;
  number: string;
  /** ISO time of the bill. */
  at: string;
  cashier: string;
  /** POS counter / machine ("" when none). */
  counter: string;
  customer: string;
  /** "pos" or an invoice (wholesale / credit) bill. */
  saleType: string;
  cash: number;
  card: number;
  upi: number;
  /** Pay later, or the part of the bill not paid. */
  credit: number;
  total: number;
  /** Old credit notes adjusted on this bill. */
  srAdjust: number;
};

export type DayEndReturn = {
  number: string;
  at: string;
  customer: string;
  refundType: string;
  /** cash / upi / card / bank — the refund's mode (cash refunds only). */
  mode: string;
  amount: number;
};

export type DayEndVoucher = { kind: "receipt" | "payment"; number: string; label: string; mode: string; amount: number };

/** One sale line of the financial year, for the category and month / year blocks. */
export type DayEndLine = { saleId: string; ymd: string; category: string; net: number; roundOff: number; qty: number };

export type DayEndDrawer = {
  opening: number;
  expected: number;
  counted: number;
  difference: number;
  toOwner: number;
  toBank: number;
  closing: number;
  shortReason: string;
};

export type DayEndInput = {
  shopName: string;
  branchCode: string;
  gstin: string;
  /** yyyy-MM-dd */
  date: string;
  printedAt: Date;
  dayBegin: { by: string; at: string } | null;
  dayEnd: { by: string; at: string } | null;
  bills: DayEndBill[];
  returns: DayEndReturn[];
  flows: CashTallyDrawerFlows;
  vouchers: DayEndVoucher[];
  /** Sale lines from the start of the financial year to the report date. */
  lines: DayEndLine[];
  /** Sale returns (₹) of the financial year by day. */
  periodReturns: { ymd: string; amount: number }[];
  drawer: DayEndDrawer | null;
};

export type ModeTotals = { cash: number; card: number; upi: number; credit: number; srAdjust: number; total: number; bills: number };
export type CashierRow = ModeTotals & { label: string };
export type CategoryRow = {
  name: string;
  day: number;
  dayPct: number;
  month: number;
  monthPct: number;
  year: number;
  dayQty: number;
};
export type PeriodRow = {
  label: string;
  bills: number;
  sales: number;
  saleReturn: number;
  net: number;
  days: number;
  avgNetPerDay: number;
  avgBillsPerDay: number;
  avgQtyPerBill: number;
  avgAmtPerBill: number;
};

export type DayEndReport = {
  input: DayEndInput;
  cashiers: CashierRow[];
  cashierTotal: ModeTotals;
  branch: {
    crNotePrev: number;
    crNoteToday: number;
    retUnadjOther: number;
    saleRetCash: number;
    saleRetOther: number;
    returnTotal: number;
    crWSale: number;
    posTotal: number;
    netSales: number;
    otherReceipt: number;
    otherPayment: number;
    prevChRefund: number;
  };
  paymentNet: { cash: number; card: number; upi: number; total: number };
  categories: CategoryRow[];
  categoryTotal: { day: number; month: number; year: number; dayQty: number };
  roundOff: { day: number; month: number; year: number };
  footFalls: { day: number; month: number };
  periods: PeriodRow[];
};

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const pct = (part: number, whole: number) => (whole > 0 ? r2((part / whole) * 100) : 0);

/** 1 April of the financial year the date is in (yyyy-MM-dd). */
export function financialYearStart(ymd: string): string {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  return `${m >= 4 ? y : y - 1}-04-01`;
}

export const monthStart = (ymd: string) => `${ymd.slice(0, 7)}-01`;

/** Calendar date in India of an ISO time (yyyy-MM-dd; "" when not a time). */
export function istYmd(iso: string | null | undefined): string {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  return t.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

const daysBetween = (fromYmd: string, toYmd: string) =>
  Math.max(1, Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86_400_000) + 1);

const emptyTotals = (): ModeTotals => ({ cash: 0, card: 0, upi: 0, credit: 0, srAdjust: 0, total: 0, bills: 0 });

function addBill(t: ModeTotals, b: DayEndBill) {
  t.cash += b.cash;
  t.card += b.card;
  t.upi += b.upi;
  t.credit += b.credit;
  t.srAdjust += b.srAdjust;
  t.total += b.total;
  t.bills += 1;
}

const roundTotals = <T extends ModeTotals>(t: T): T => ({
  ...t,
  cash: r2(t.cash),
  card: r2(t.card),
  upi: r2(t.upi),
  credit: r2(t.credit),
  srAdjust: r2(t.srAdjust),
  total: r2(t.total),
});

function periodRow(label: string, fromYmd: string, toYmd: string, lines: DayEndLine[], returns: DayEndInput["periodReturns"]): PeriodRow {
  const inRange = lines.filter((l) => l.ymd >= fromYmd && l.ymd <= toYmd);
  const bills = new Set(inRange.map((l) => l.saleId)).size;
  const sales = r2(inRange.reduce((s, l) => s + l.net, 0));
  const qty = inRange.reduce((s, l) => s + l.qty, 0);
  const saleReturn = r2(returns.filter((r) => r.ymd >= fromYmd && r.ymd <= toYmd).reduce((s, r) => s + r.amount, 0));
  const net = r2(sales - saleReturn);
  // Days the shop has been billing in the period (from its first bill), like the old print's 29.
  const first = inRange.reduce((m, l) => (l.ymd < m ? l.ymd : m), toYmd);
  const days = bills > 0 ? daysBetween(first, toYmd) : daysBetween(fromYmd, toYmd);
  return {
    label,
    bills,
    sales,
    saleReturn,
    net,
    days,
    avgNetPerDay: r2(net / days),
    avgBillsPerDay: r2(bills / days),
    avgQtyPerBill: bills > 0 ? r2(qty / bills) : 0,
    avgAmtPerBill: bills > 0 ? r2(sales / bills) : 0,
  };
}

export function buildDayEndReport(input: DayEndInput): DayEndReport {
  // 2. Counter / cashier payment summary.
  const byCashier = new Map<string, CashierRow>();
  const cashierTotal = emptyTotals();
  for (const b of input.bills) {
    const label = `${b.counter || input.branchCode}: ${b.cashier || "—"}`;
    const row = byCashier.get(label) ?? { label, ...emptyTotals() };
    addBill(row, b);
    addBill(cashierTotal, b);
    byCashier.set(label, row);
  }
  const cashiers = [...byCashier.values()].map(roundTotals).sort((a, b) => a.label.localeCompare(b.label));

  // 3. Branch row.
  const isCreditNote = (r: DayEndReturn) => r.refundType.toLowerCase() === "credit_note";
  const isDrawerRefund = (r: DayEndReturn) => /_refund$/.test(r.refundType.toLowerCase());
  const sum = (rows: DayEndReturn[]) => r2(rows.reduce((s, r) => s + r.amount, 0));
  const crNoteToday = sum(input.returns.filter(isCreditNote));
  const retUnadjOther = sum(input.returns.filter((r) => !isCreditNote(r) && !isDrawerRefund(r)));
  const saleRetCash = sum(input.returns.filter((r) => isDrawerRefund(r) && r.mode === "cash"));
  const saleRetOther = sum(input.returns.filter((r) => isDrawerRefund(r) && r.mode !== "cash"));
  const returnTotal = r2(crNoteToday + retUnadjOther + saleRetCash + saleRetOther);
  const posTotal = r2(input.bills.filter((b) => b.saleType === "pos").reduce((s, b) => s + b.total, 0));
  const crWSale = r2(input.bills.filter((b) => b.saleType !== "pos").reduce((s, b) => s + b.total, 0));
  const f = input.flows;
  const branch = {
    crNotePrev: r2(input.bills.reduce((s, b) => s + b.srAdjust, 0)),
    crNoteToday,
    retUnadjOther,
    saleRetCash,
    saleRetOther,
    returnTotal,
    crWSale,
    posTotal,
    netSales: r2(posTotal + crWSale - returnTotal),
    otherReceipt: r2(f.receipts.total + f.advances.total),
    otherPayment: r2(f.supplierPayments.total + f.expenses.total + f.employeeSalary.total + f.thirdPartyPayments.total),
    prevChRefund: r2(f.advanceRefunds.total),
  };

  // 4. Payment type net total: what came in by mode, less refunds paid in that mode.
  const refunds = f.saleReturnRefunds;
  const paymentNet = {
    cash: r2(cashierTotal.cash - refunds.cash),
    card: r2(cashierTotal.card - refunds.card),
    upi: r2(cashierTotal.upi - refunds.upi),
    total: 0,
  };
  paymentNet.total = r2(paymentNet.cash + paymentNet.card + paymentNet.upi);

  // 5. Category-wise.
  const mStart = monthStart(input.date);
  const fyStart = financialYearStart(input.date);
  const cats = new Map<string, CategoryRow>();
  const roundOff = { day: 0, month: 0, year: 0 };
  for (const l of input.lines) {
    if (l.ymd < fyStart || l.ymd > input.date) continue;
    const name = (l.category || "").trim().toUpperCase() || "MISC CAT. ITEMS";
    const row = cats.get(name) ?? { name, day: 0, dayPct: 0, month: 0, monthPct: 0, year: 0, dayQty: 0 };
    const gross = l.net - l.roundOff;
    row.year += gross;
    roundOff.year += l.roundOff;
    if (l.ymd >= mStart) {
      row.month += gross;
      roundOff.month += l.roundOff;
    }
    if (l.ymd === input.date) {
      row.day += gross;
      row.dayQty += l.qty;
      roundOff.day += l.roundOff;
    }
    cats.set(name, row);
  }
  const categoryTotal = { day: 0, month: 0, year: 0, dayQty: 0 };
  for (const c of cats.values()) {
    categoryTotal.day += c.day;
    categoryTotal.month += c.month;
    categoryTotal.year += c.year;
    categoryTotal.dayQty += c.dayQty;
  }
  const categories = [...cats.values()]
    .filter((c) => Math.abs(c.month) >= 0.005 || Math.abs(c.day) >= 0.005)
    .map((c) => ({
      ...c,
      day: r2(c.day),
      month: r2(c.month),
      year: r2(c.year),
      dayPct: pct(c.day, categoryTotal.day),
      monthPct: pct(c.month, categoryTotal.month),
    }))
    .sort((a, b) => b.month - a.month || a.name.localeCompare(b.name));

  // 6. Foot falls: no visitor count in the app — the bills stand in for them.
  const monthBills = new Set(input.lines.filter((l) => l.ymd >= mStart && l.ymd <= input.date).map((l) => l.saleId)).size;

  // 7. Month to date and year to date.
  const periods = [
    periodRow("Month to Date", mStart, input.date, input.lines, input.periodReturns),
    periodRow("Year to Date", fyStart, input.date, input.lines, input.periodReturns),
  ];

  return {
    input,
    cashiers,
    cashierTotal: roundTotals(cashierTotal),
    branch,
    paymentNet,
    categories,
    categoryTotal: {
      day: r2(categoryTotal.day),
      month: r2(categoryTotal.month),
      year: r2(categoryTotal.year),
      dayQty: r2(categoryTotal.dayQty),
    },
    roundOff: { day: r2(roundOff.day), month: r2(roundOff.month), year: r2(roundOff.year) },
    footFalls: { day: cashierTotal.bills, month: monthBills },
    periods,
  };
}

// ─── Print ──────────────────────────────────────────────────────────────

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const dayEndMoney = (n: number) =>
  (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
const m = dayEndMoney;
/** Blank for a zero, as the old print leaves empty cells. */
const mz = (n: number) => (Math.abs(n) < 0.005 ? "" : m(n));

/** "29-Nov-26" */
export function dayEndTitleDate(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  const mon = d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
  return `${ymd.slice(8, 10)}-${mon}-${ymd.slice(2, 4)}`;
}

/** "28-11-26 09:47 PM" in India time. */
export function dayEndStamp(at: string | Date | null | undefined): string {
  if (!at) return "";
  const t = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(t.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(t);
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? "";
  return `${get("day")}-${get("month")}-${get("year")} ${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()}`;
}

const timeOnly = (iso: string) => dayEndStamp(iso).slice(9);

const MODE_LABEL: Record<string, string> = { cash: "Cash", card: "Card", upi: "UPI", bank: "Bank" };
const REFUND_LABEL: Record<string, string> = {
  credit_note: "Credit note",
  cash_refund: "Refund",
  upi_refund: "Refund",
  card_refund: "Refund",
  bank_refund: "Refund",
};

export function dayEndReportHtml(report: DayEndReport, opts: { detailed: boolean }): string {
  const { input: inp, branch: b } = report;
  const title = `${inp.shopName}${inp.branchCode && !inp.shopName.toUpperCase().includes(inp.branchCode) ? ` (${inp.branchCode})` : ""}`;
  const begin = inp.dayBegin ? `Day Begin By : ${esc(inp.dayBegin.by)} ${esc(dayEndStamp(inp.dayBegin.at))}` : "Day Begin By : —";
  const end = inp.dayEnd ? `Day End By : ${esc(inp.dayEnd.by)} ${esc(dayEndStamp(inp.dayEnd.at))}` : "Day End By : (day not closed)";

  const parts: string[] = [];

  // Header
  parts.push(`<div class="hd">${opts.detailed ? "" : `<div class="pg">Page 1 of 1</div>`}
<h1>${esc(title)}</h1>
<div class="sub"><b>Day-End Sales Report for ${esc(dayEndTitleDate(inp.date))} For Category-Wise${opts.detailed ? " (Detailed)" : ""}</b> &nbsp; ${begin} &nbsp; ${end}</div>
<div class="sub">Printed On: ${esc(dayEndStamp(inp.printedAt))}${inp.gstin ? ` &nbsp; GSTIN: ${esc(inp.gstin)}` : ""}</div></div>`);

  // Payment summary per counter / cashier
  const t = report.cashierTotal;
  // Optional columns: Credit only when a bill is really unpaid; Cr.Note Adj when a sale return /
  // credit note was adjusted on a bill, so Cash + Card + UPI + these = Total.
  const showCredit = t.credit > 0;
  const showAdj = t.srAdjust > 0;
  const optTds = (c: ModeTotals) =>
    `${showAdj ? `<td class="n">${m(c.srAdjust)}</td>` : ""}${showCredit ? `<td class="n">${m(c.credit)}</td>` : ""}`;
  const cashierRows = report.cashiers
    .map((c) => `<tr><td>${esc(c.label)}</td><td class="n">${m(c.cash)}</td><td class="n">${m(c.card)}</td><td class="n">${m(c.upi)}</td>${optTds(c)}<td class="n">${m(c.total)}</td><td class="n">${c.bills}</td></tr>`)
    .join("");
  const cols = 6 + (showAdj ? 1 : 0) + (showCredit ? 1 : 0);
  parts.push(`<table class="blk"><thead><tr><th>Mc:Csh/Pmt</th><th class="n">Cash</th><th class="n">Credit<br>/Debit Card</th><th class="n">UPI<br>(QR)</th>${
    showAdj ? `<th class="n">Cr.Note<br>Adj</th>` : ""
  }${showCredit ? `<th class="n">Credit</th>` : ""}<th class="n">Total</th><th class="n">Pmt.<br>Bill#</th></tr></thead><tbody>${cashierRows || `<tr><td colspan="${cols}">No bills on this day.</td></tr>`}
<tr class="t"><td>*Bills= ${t.bills}</td><td class="n">${m(t.cash)}</td><td class="n">${m(t.card)}</td><td class="n">${m(t.upi)}</td>${optTds(t)}<td class="n">${m(t.total)}</td><td class="n">${t.bills}</td></tr></tbody></table>`);

  // Branch row
  const branchCells = [
    b.crNotePrev, b.crNoteToday, b.retUnadjOther, b.saleRetCash, b.saleRetOther, b.returnTotal, b.crWSale,
    b.posTotal, b.netSales, b.otherReceipt, b.otherPayment, b.prevChRefund,
  ];
  const branchTds = (vals: number[]) => vals.map((v) => `<td class="n">${mz(v)}</td>`).join("");
  parts.push(`<table class="blk sm"><thead><tr><th>Branch</th><th class="n">Cr.Note<br>(Prev)</th><th class="n">Cr.Note<br>(Today)</th><th class="n">Ret.<br>Unadj/Oth</th><th class="n">Sale-Ret.<br>Cash</th><th class="n">Sale-Ret.<br>Oth</th><th class="n">Return<br>Total</th><th class="n">Cr/W.Sale</th><th class="n">POS Total</th><th class="n">Net Sales</th><th class="n">Other<br>Receipt</th><th class="n">Other<br>Payment</th><th class="n">Prv CH<br>Refund</th></tr></thead>
<tbody><tr><td>${esc(inp.branchCode)}</td>${branchTds(branchCells)}</tr><tr class="t"><td></td>${branchTds(branchCells)}</tr></tbody></table>`);

  // Payment type net total
  const pn = report.paymentNet;
  parts.push(`<table class="blk half"><thead><tr><th>Payment Type</th><th class="n">Cash</th><th class="n">Credit<br>/Debit Card</th><th class="n">UPI<br>(QR)</th><th class="n">Net Payments<br>Total</th></tr></thead>
<tbody><tr class="t"><td>Net Total :</td><td class="n">${m(pn.cash)}</td><td class="n">${m(pn.card)}</td><td class="n">${m(pn.upi)}</td><td class="n">${m(pn.total)}</td></tr></tbody></table><hr>`);

  // Category-wise
  const ct = report.categoryTotal;
  const ro = report.roundOff;
  const catRows = report.categories
    .map((c) => `<tr><td>${esc(c.name)}</td>${opts.detailed ? `<td class="n">${c.dayQty}</td>` : ""}<td class="n">${m(c.day)}</td><td class="n">${m(c.dayPct)}</td><td class="n">${m(c.month)}</td><td class="n">${m(c.monthPct)}</td><td class="n">${m(c.year)}</td></tr>`)
    .join("");
  const qtyCell = (v: string) => (opts.detailed ? `<td class="n">${v}</td>` : "");
  parts.push(`<table class="blk"><thead><tr><th>Category Name</th>${opts.detailed ? `<th class="n">Date Qty</th>` : ""}<th class="n">Date Total</th><th class="n">% Tot</th><th class="n">Month Total</th><th class="n">% Tot</th><th class="n">Year Total</th></tr></thead>
<tbody>${catRows || `<tr><td colspan="7">No sales.</td></tr>`}
<tr class="sep"><td class="r">Round Off :</td>${qtyCell("")}<td class="n">${m(ro.day)}</td><td></td><td class="n">${m(ro.month)}</td><td></td><td class="n">${m(ro.year)}</td></tr>
<tr><td class="r">Gross Amount :</td>${qtyCell(String(ct.dayQty))}<td class="n">${m(ct.day)}</td><td></td><td class="n">${m(ct.month)}</td><td></td><td class="n">${m(ct.year)}</td></tr>
<tr class="t"><td class="r">Sale Amount (POS) :</td>${qtyCell("")}<td class="n">${m(ct.day + ro.day)}</td><td></td><td class="n">${m(ct.month + ro.month)}</td><td></td><td class="n">${m(ct.year + ro.year)}</td></tr>
<tr><td class="r">Foot Falls :</td>${qtyCell("")}<td class="n">${report.footFalls.day}</td><td></td><td class="n">${report.footFalls.month}</td><td></td><td></td></tr>
<tr><td class="r">Falls Conversion Ratio :</td>${qtyCell("")}<td class="n">${report.footFalls.day > 0 ? "100.00 %" : ""}</td><td></td><td class="n">${report.footFalls.month > 0 ? "100.00 %" : ""}</td><td></td><td></td></tr></tbody></table>`);

  // Month to date / year to date
  const periodRows = report.periods
    .map((p) => `<tr><td class="nw">${esc(p.label)}</td><td class="n">${p.bills}</td><td class="n">${m(p.sales)}</td><td class="n">${m(p.saleReturn)}</td><td class="n">${m(p.net)}</td><td class="n">${m(p.avgNetPerDay)}</td><td class="n">${m(p.avgBillsPerDay)}</td><td class="n">${m(p.avgQtyPerBill)}</td><td class="n">${m(p.avgAmtPerBill)}</td><td class="n">${p.days}</td></tr>`)
    .join("");
  parts.push(`<table class="blk pd"><thead><tr><th></th><th class="n">POS<br>Bills</th><th class="n">Sales (POS)</th><th class="n">Sale Return</th><th class="n">Net Sales</th><th class="n">Avg Net<br>per Day</th><th class="n">Avg Bill<br>per Day</th><th class="n">Avg Qty<br>per Bill</th><th class="n">Avg POS<br>Amt/Bill</th><th class="n">Days</th></tr></thead><tbody>${periodRows}</tbody></table>`);

  if (opts.detailed) parts.push(detailedHtml(report));

  parts.push(`<div class="sig"><div>Clerk / Supervisor</div><div>Branch Manager</div><div>Auditor</div></div>`);
  parts.push(`<div class="foot">Foot falls: the app does not count visitors, so bills are shown (conversion 100 %). Year = from 1 April.</div>`);

  return `<!doctype html><html><head><meta charset="utf-8"><title>Day-End Sales Report ${esc(inp.branchCode)} ${esc(inp.date)}</title><style>
@page{size:A4 portrait;margin:10mm}
body{font-family:"Courier New",Courier,monospace;font-size:13.5px;line-height:1.3;color:#000;margin:0}
.hd{position:relative;margin-bottom:8px}.pg{position:absolute;right:0;top:0;font-family:Arial,sans-serif;font-size:12px}
h1{font-family:Arial,sans-serif;font-size:20px;margin:0}
.sub{font-family:Arial,sans-serif;font-size:13px;margin-top:3px}
h2{font-family:Arial,sans-serif;font-size:15px;margin:12px 0 4px;page-break-after:avoid}
table{width:100%;border-collapse:collapse}
table.blk{margin:6px 0 10px}table.half{width:75%}
table.sm{font-family:Arial,sans-serif;font-size:12px}table.pd{font-family:Arial,sans-serif;font-size:12.5px}
th{font-weight:normal;text-align:left;vertical-align:bottom;border-bottom:1px dashed #000;padding:2px}
td{padding:2px;vertical-align:top}
.n{text-align:right;white-space:nowrap}.nw{white-space:nowrap}.r{text-align:right}
tr.t td{border-top:1px dashed #000;font-weight:bold}
tr.sep td{border-top:1px dashed #000}
table.d{font-family:Arial,sans-serif;font-size:12.5px}table.d th,table.d td{padding:2px 3px}table.d th{border:1px solid #888;background:#eee;font-weight:bold}
table.d td{border:1px solid #bbb}
hr{border:0;border-top:1px dashed #000;margin:6px 0}
.sig{display:flex;justify-content:space-between;margin-top:56px;font-family:Arial,sans-serif;font-size:13px}
.sig div{width:28%;border-top:1px dashed #000;padding-top:3px;text-align:center}
.foot{margin-top:14px;font-family:Arial,sans-serif;font-size:11px;color:#333}
thead{display:table-header-group}tr{page-break-inside:avoid}
@media screen{body{padding:16px}}
</style></head><body>${parts.join("\n")}</body></html>`;
}

function detailedHtml(report: DayEndReport): string {
  const inp = report.input;
  const out: string[] = [];
  out.push(`<h2>Bills of the day (${inp.bills.length})</h2>`);
  const bills = [...inp.bills].sort((a, b) => a.at.localeCompare(b.at));
  out.push(`<table class="d"><thead><tr><th>Bill No</th><th>Time</th><th>Cashier</th><th>Customer</th><th>Type</th><th class="n">Cash</th><th class="n">Card</th><th class="n">UPI</th><th class="n">Credit</th><th class="n">Cr.Note adj</th><th class="n">Total</th></tr></thead><tbody>${
    bills
      .map((x) => `<tr><td>${esc(x.number)}</td><td>${esc(timeOnly(x.at))}</td><td>${esc(x.cashier)}</td><td>${esc(x.customer)}</td><td>${x.saleType === "pos" ? "POS" : "Invoice"}</td><td class="n">${mz(x.cash)}</td><td class="n">${mz(x.card)}</td><td class="n">${mz(x.upi)}</td><td class="n">${mz(x.credit)}</td><td class="n">${mz(x.srAdjust)}</td><td class="n">${m(x.total)}</td></tr>`)
      .join("") || `<tr><td colspan="11">No bills.</td></tr>`
  }<tr class="t"><td colspan="5">Total</td><td class="n">${m(report.cashierTotal.cash)}</td><td class="n">${m(report.cashierTotal.card)}</td><td class="n">${m(report.cashierTotal.upi)}</td><td class="n">${m(report.cashierTotal.credit)}</td><td class="n">${m(report.branch.crNotePrev)}</td><td class="n">${m(report.cashierTotal.total)}</td></tr></tbody></table>`);

  out.push(`<h2>Sale returns of the day (${inp.returns.length})</h2>`);
  out.push(`<table class="d"><thead><tr><th>Return No</th><th>Time</th><th>Customer</th><th>Given as</th><th>Mode</th><th class="n">Amount</th></tr></thead><tbody>${
    inp.returns
      .map((x) => `<tr><td>${esc(x.number)}</td><td>${esc(timeOnly(x.at))}</td><td>${esc(x.customer)}</td><td>${esc(REFUND_LABEL[x.refundType.toLowerCase()] ?? x.refundType)}</td><td>${/_refund$/.test(x.refundType.toLowerCase()) ? esc(MODE_LABEL[x.mode] ?? x.mode) : ""}</td><td class="n">${m(x.amount)}</td></tr>`)
      .join("") || `<tr><td colspan="6">No sale returns.</td></tr>`
  }<tr class="t"><td colspan="5">Total</td><td class="n">${m(report.branch.returnTotal)}</td></tr></tbody></table>`);

  if (inp.vouchers.length) {
    out.push(`<h2>Other receipts and payments</h2>`);
    out.push(`<table class="d"><thead><tr><th>Type</th><th>No</th><th>Details</th><th>Mode</th><th class="n">Amount</th></tr></thead><tbody>${inp.vouchers
      .map((v) => `<tr><td>${v.kind === "receipt" ? "Receipt" : "Payment"}</td><td>${esc(v.number)}</td><td>${esc(v.label)}</td><td>${esc(MODE_LABEL[v.mode] ?? v.mode)}</td><td class="n">${m(v.amount)}</td></tr>`)
      .join("")}</tbody></table>`);
  }

  const d = inp.drawer;
  if (d) {
    out.push(`<h2>Cash drawer (Account Tally)</h2>`);
    out.push(`<table class="d half"><tbody>
<tr><td>Opening cash</td><td class="n">${m(d.opening)}</td></tr>
<tr><td>Expected cash</td><td class="n">${m(d.expected)}</td></tr>
<tr><td>Cash counted</td><td class="n">${m(d.counted)}</td></tr>
<tr><td>Short (−) / Excess (+)</td><td class="n">${m(d.difference)}${d.shortReason ? ` · ${esc(d.shortReason)}` : ""}</td></tr>
<tr><td>Handed to owner</td><td class="n">${m(d.toOwner)}</td></tr>
<tr><td>Deposited to bank</td><td class="n">${m(d.toBank)}</td></tr>
<tr class="t"><td>Closing cash (next day's opening)</td><td class="n">${m(d.closing)}</td></tr></tbody></table>`);
  }
  return out.join("\n");
}
