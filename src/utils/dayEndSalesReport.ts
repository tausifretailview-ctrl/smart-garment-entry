/**
 * Day-End Sales Report (Dec 2026, Patel R Choice: the "Day-End Sales Report ... For
 * Category-Wise" of their old software, printed in every shop after the day is closed).
 *
 * Same blocks, rows and columns as that print:
 *  1. Header: shop (branch code), report date, Day Begin / Day End by user and time, printed on.
 *  2. Payment summary per counter / cashier: Cash, Credit/Debit Card, UPI, Total, bills.
 *  3. Branch row: Cr.Note (prev / today), Ret. unadj / other, Sale-Ret cash / other, Return
 *     total, Cr/W.Sale, POS total, Net sales, Other receipt, Other payment, Prv CH refund.
 *  4. Payment type net total (sales less refunds, by mode), then loyalty points issued and
 *     redeemed (Dec 2026, PRC asked; shown only when the day's bills gave or used points).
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
  /** Loyalty points the bill gave the customer (net of later edits). */
  pointsIssued?: number;
  /** Loyalty points the customer used on the bill. */
  pointsRedeemed?: number;
  /** ₹ taken off the bill for the points used. */
  pointsValue?: number;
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
  points: DayEndPoints;
};

export type DayEndPoints = { issued: number; issuedBills: number; redeemed: number; redeemedBills: number; redeemedValue: number };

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

  // Loyalty points of the day's bills.
  const points: DayEndPoints = { issued: 0, issuedBills: 0, redeemed: 0, redeemedBills: 0, redeemedValue: 0 };
  for (const bill of input.bills) {
    const given = bill.pointsIssued ?? 0;
    const used = bill.pointsRedeemed ?? 0;
    const value = bill.pointsValue ?? 0;
    if (given > 0) {
      points.issued += given;
      points.issuedBills += 1;
    }
    if (used > 0 || value > 0) {
      points.redeemed += Math.max(0, used);
      points.redeemedBills += 1;
      points.redeemedValue += Math.max(0, value);
    }
  }
  points.issued = r2(points.issued);
  points.redeemed = r2(points.redeemed);
  points.redeemedValue = r2(points.redeemedValue);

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
    points,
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

/** Points: whole numbers without decimals, blank for 0. */
const ptz = (v: number | undefined) => {
  const p = Number(v) || 0;
  if (Math.abs(p) < 0.005) return "";
  return Number.isInteger(p) ? String(p) : m(p);
};

const timeOnly = (iso: string) => dayEndStamp(iso).slice(9);

const MODE_LABEL: Record<string, string> = { cash: "Cash", card: "Card", upi: "UPI", bank: "Bank" };
const REFUND_LABEL: Record<string, string> = {
  credit_note: "Credit note",
  cash_refund: "Refund",
  upi_refund: "Refund",
  card_refund: "Refund",
  bank_refund: "Refund",
};

/** Right-aligned number cell. */
const n = (v: string) => `<td class="n">${v}</td>`;

/** A cell that shows nothing worth printing: empty, 0, 0.00 or 0.00 %. */
const isBlankCell = (td: string) => /^-?0*(?:\.0+)?\s*%?$/.test(td.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim());

/**
 * Table with grid lines. Every column after the first whose cells are all 0 / empty is left out,
 * so the printout only shows what happened that day. With no data rows at all, every column stays.
 * Foot rows are totals (bold) unless plainFoot, where only a line is drawn above the first.
 */
export function gridTable(
  cls: string,
  head: string[],
  rows: string[][],
  foot: string[][],
  emptyMsg?: string,
  opts: { plainFoot?: boolean } = {},
): string {
  const all = [...rows, ...foot];
  const keep = head.map((_, i) => i === 0 || (rows.length === 0 && !!emptyMsg) || all.some((r) => r[i] !== undefined && !isBlankCell(r[i])));
  const pick = (cells: string[]) => cells.filter((_, i) => keep[i]).join("");
  const th = head.map((h, i) => `<th${i ? ' class="n"' : ""}>${h}</th>`);
  const body = rows.map((r) => `<tr>${pick(r)}</tr>`);
  if (!rows.length && emptyMsg) body.push(`<tr><td colspan="${keep.filter(Boolean).length}">${esc(emptyMsg)}</td></tr>`);
  foot.forEach((r, i) => {
    const c = opts.plainFoot ? (i === 0 ? ' class="sep"' : "") : ' class="t"';
    body.push(`<tr${c}>${pick(r)}</tr>`);
  });
  return `<table class="${cls}"><thead><tr>${pick(th)}</tr></thead><tbody>${body.join("")}</tbody></table>`;
}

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

  // Payment summary per counter / cashier. Columns with only 0 in them are left out by gridTable,
  // so Credit / Cr.Note Adj show only when a bill really has them.
  const t = report.cashierTotal;
  const payCells = (c: ModeTotals) => [n(m(c.cash)), n(m(c.card)), n(m(c.upi)), n(m(c.srAdjust)), n(m(c.credit)), n(m(c.total))];
  parts.push(
    gridTable(
      "blk",
      ["Mc:Csh/Pmt", "Cash", "Credit<br>/Debit Card", "UPI<br>(QR)", "Cr.Note<br>Adj", "Credit", "Total", "Pmt.<br>Bill#"],
      report.cashiers.map((c) => [`<td>${esc(c.label)}</td>`, ...payCells(c), n(String(c.bills))]),
      [[`<td>*Bills= ${t.bills}</td>`, ...payCells(t), n(String(t.bills))]],
      "No bills on this day.",
    ),
  );

  // Branch row
  const branchCells = [
    b.crNotePrev, b.crNoteToday, b.retUnadjOther, b.saleRetCash, b.saleRetOther, b.returnTotal, b.crWSale,
    b.posTotal, b.netSales, b.otherReceipt, b.otherPayment, b.prevChRefund,
  ].map((v) => n(mz(v)));
  parts.push(
    gridTable(
      "blk sm",
      ["Branch", "Cr.Note<br>(Prev)", "Cr.Note<br>(Today)", "Ret.<br>Unadj/Oth", "Sale-Ret.<br>Cash", "Sale-Ret.<br>Oth", "Return<br>Total", "Cr/W.Sale", "POS Total", "Net Sales", "Other<br>Receipt", "Other<br>Payment", "Prv CH<br>Refund"],
      [[`<td>${esc(inp.branchCode)}</td>`, ...branchCells]],
      [[`<td>Total</td>`, ...branchCells]],
    ),
  );

  // Payment type net total
  const pn = report.paymentNet;
  parts.push(
    gridTable(
      "blk half",
      ["Payment Type", "Cash", "Credit<br>/Debit Card", "UPI<br>(QR)", "Net Payments<br>Total"],
      [],
      [[`<td>Net Total :</td>`, n(m(pn.cash)), n(m(pn.card)), n(m(pn.upi)), n(m(pn.total))]],
    ),
  );

  // Loyalty points (only when the day's bills gave or used any).
  const pt = report.points;
  if (pt.issued > 0 || pt.redeemed > 0 || pt.redeemedValue > 0) {
    const pts = (v: number) => n(Number.isInteger(v) ? String(v) : m(v));
    parts.push(
      gridTable(
        "blk half",
        ["Loyalty Points", "Points<br>Issued", "Bills", "Points<br>Redeemed", "Bills", "Redeemed<br>Value (₹)"],
        [],
        [[`<td>Points :</td>`, pts(pt.issued), n(String(pt.issuedBills)), pts(pt.redeemed), n(String(pt.redeemedBills)), n(m(pt.redeemedValue))]],
      ),
    );
  }

  // Category-wise
  const ct = report.categoryTotal;
  const ro = report.roundOff;
  const lbl = (s: string) => `<td class="r">${s}</td>`;
  const qty = (v: string) => (opts.detailed ? [n(v)] : []);
  parts.push(
    gridTable(
      "blk",
      ["Category Name", ...(opts.detailed ? ["Date Qty"] : []), "Date Total", "% Tot", "Month Total", "% Tot", "Year Total"],
      report.categories.map((c) => [`<td>${esc(c.name)}</td>`, ...qty(String(c.dayQty)), n(m(c.day)), n(m(c.dayPct)), n(m(c.month)), n(m(c.monthPct)), n(m(c.year))]),
      [
        [lbl("Round Off :"), ...qty(""), n(m(ro.day)), "<td></td>", n(m(ro.month)), "<td></td>", n(m(ro.year))],
        [lbl("Gross Amount :"), ...qty(String(ct.dayQty)), n(m(ct.day)), "<td></td>", n(m(ct.month)), "<td></td>", n(m(ct.year))],
        [lbl("<b>Sale Amount (POS) :</b>"), ...qty(""), n(`<b>${m(ct.day + ro.day)}</b>`), "<td></td>", n(`<b>${m(ct.month + ro.month)}</b>`), "<td></td>", n(`<b>${m(ct.year + ro.year)}</b>`)],
        [lbl("Foot Falls :"), ...qty(""), n(String(report.footFalls.day)), "<td></td>", n(String(report.footFalls.month)), "<td></td>", "<td></td>"],
        [lbl("Falls Conversion Ratio :"), ...qty(""), n(report.footFalls.day > 0 ? "100.00 %" : ""), "<td></td>", n(report.footFalls.month > 0 ? "100.00 %" : ""), "<td></td>", "<td></td>"],
      ],
      "No sales.",
      { plainFoot: true },
    ),
  );

  // Month to date / year to date
  parts.push(
    gridTable(
      "blk pd",
      ["", "POS<br>Bills", "Sales (POS)", "Sale Return", "Net Sales", "Avg Net<br>per Day", "Avg Bill<br>per Day", "Avg Qty<br>per Bill", "Avg POS<br>Amt/Bill", "Days"],
      report.periods.map((p) => [`<td class="nw"><b>${esc(p.label)}</b></td>`, n(String(p.bills)), n(m(p.sales)), n(m(p.saleReturn)), n(m(p.net)), n(m(p.avgNetPerDay)), n(m(p.avgBillsPerDay)), n(m(p.avgQtyPerBill)), n(m(p.avgAmtPerBill)), n(String(p.days))]),
      [],
    ),
  );

  if (opts.detailed) parts.push(detailedHtml(report));

  parts.push(`<div class="sig"><div>Clerk / Supervisor</div><div>Branch Manager</div><div>Auditor</div></div>`);
  parts.push(`<div class="foot">Foot falls: the app does not count visitors, so bills are shown (conversion 100 %). Year = from 1 April.</div>`);

  return `<!doctype html><html><head><meta charset="utf-8"><title>Day-End Sales Report ${esc(inp.branchCode)} ${esc(inp.date)}</title><style>
@page{size:A4 portrait;margin:10mm}
body{font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.35;color:#000;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.hd{position:relative;margin-bottom:8px}.pg{position:absolute;right:0;top:0;font-size:12px}
h1{font-size:21px;margin:0}
.sub{font-size:13px;margin-top:3px}
h2{font-size:15px;margin:14px 0 4px;page-break-after:avoid}
table{width:100%;border-collapse:collapse;border:1.5px solid #000}
table.blk{margin:8px 0 12px}table.half{width:75%}
table.sm{font-size:12.5px}table.pd{font-size:13px}
th,td{border:1px solid #555;padding:4px 6px}
th{font-weight:bold;text-align:left;vertical-align:bottom;background:#e6e6e6;color:#000}
td{vertical-align:top;color:#000}
th.n{text-align:right}
.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.nw{white-space:nowrap}.r{text-align:right}
tr.t td{font-weight:bold;background:#f2f2f2;border-top:1.5px solid #000}
tr.sep td{border-top:1.5px solid #000}
table.d{font-size:13px}
.sig{display:flex;justify-content:space-between;margin-top:56px;font-size:13px}
.sig div{width:28%;border-top:1px solid #000;padding-top:3px;text-align:center}
.foot{margin-top:14px;font-size:11px;color:#333}
thead{display:table-header-group}tr{page-break-inside:avoid}
@media screen{body{padding:16px}}
</style></head><body>${parts.join("\n")}</body></html>`;
}

function detailedHtml(report: DayEndReport): string {
  const inp = report.input;
  const out: string[] = [];
  out.push(`<h2>Bills of the day (${inp.bills.length})</h2>`);
  const bills = [...inp.bills].sort((a, b) => a.at.localeCompare(b.at));
  const ct = report.cashierTotal;
  out.push(
    gridTable(
      "d",
      ["Bill No", "Time", "Cashier", "Customer", "Type", "Cash", "Card", "UPI", "Credit", "Cr.Note adj", "Pts<br>Issued", "Pts<br>Redeemed", "Total"],
      bills.map((x) => [`<td>${esc(x.number)}</td>`, `<td>${esc(timeOnly(x.at))}</td>`, `<td>${esc(x.cashier)}</td>`, `<td>${esc(x.customer)}</td>`, `<td>${x.saleType === "pos" ? "POS" : "Invoice"}</td>`, n(mz(x.cash)), n(mz(x.card)), n(mz(x.upi)), n(mz(x.credit)), n(mz(x.srAdjust)), n(ptz(x.pointsIssued)), n(ptz(x.pointsRedeemed)), n(m(x.total))]),
      [["<td>Total</td>", "<td></td>", "<td></td>", "<td></td>", "<td></td>", n(m(ct.cash)), n(m(ct.card)), n(m(ct.upi)), n(m(ct.credit)), n(m(ct.srAdjust)), n(ptz(report.points.issued)), n(ptz(report.points.redeemed)), n(m(ct.total))]],
      "No bills.",
    ),
  );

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
