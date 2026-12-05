/**
 * Accounts → Loans & EMI (Dec 2026): a business loan and its monthly EMIs.
 *
 * Postings (stored like a third-party voucher: voucher_entries.reference_type "third_party",
 * reference_id = the loan ledger, journal "ThirdPartyVoucher" with the voucher id, so cash
 * tallies, the Day Book, the bank ledger and the GL reports already show them):
 *   loan received   Dr Bank (amount − fee) · Dr Interest on Loan (processing fee) · Cr Loan
 *   EMI / part pay  Dr Loan (principal) · Dr Interest on Loan (interest) · Cr Bank (amount)
 * The loan ledger is a "Loans (Liability)" account; its balance is what is still owed.
 *
 * The schedule is worked out from the loan terms and the payments made, so a part payment
 * shortens the loan (same EMI, fewer months), as banks do by default.
 */

export type InterestMethod = "reducing" | "flat";
export type LoanPaymentKind = "emi" | "part_payment" | "closure";

export type LoanTerms = {
  principal: number;
  /** Yearly interest, per cent (10.5 = 10.5 % a year). */
  annual_rate: number;
  tenure_months: number;
  interest_method: InterestMethod;
  emi_amount: number;
  /** yyyy-MM-dd of the first EMI; later EMIs fall on the same day of each month. */
  first_emi_date: string;
};

export type LoanPayment = {
  id: string;
  kind: LoanPaymentKind;
  installment_no: number | null;
  paid_on: string;
  amount: number;
  principal_amount: number;
  interest_amount: number;
  voucher_id?: string | null;
};

export type ScheduleStatus = "paid" | "overdue" | "next" | "upcoming";

export type ScheduleRow = {
  installment_no: number;
  due_date: string;
  emi: number;
  interest: number;
  principal: number;
  /** Still owed after this EMI. */
  balance: number;
  status: ScheduleStatus;
  payment: LoanPayment | null;
};

export const LOAN_LEDGER_GROUP = "Loans (Liability)" as const;
export const LOAN_INTEREST_LEDGER = { name: "Interest on Loan", group: "Indirect Expenses" } as const;
/** Every loan voucher's description starts with this (the Third-party screen leaves them to Loans & EMI). */
export const LOAN_VOUCHER_PREFIX = "Loan " as const;

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Monthly EMI, whole rupees (banks round the EMI; it can be changed on the loan). */
export function computeEmi(principal: number, annualRate: number, months: number, method: InterestMethod = "reducing"): number {
  const p = Number(principal) || 0;
  const n = Math.max(1, Math.floor(Number(months) || 0));
  const rate = Math.max(0, Number(annualRate) || 0);
  if (p <= 0) return 0;
  if (method === "flat") return Math.round((p + (p * rate * n) / 1200) / n);
  const r = rate / 1200;
  if (r === 0) return Math.round(p / n);
  const f = Math.pow(1 + r, n);
  return Math.round((p * r * f) / (f - 1));
}

/** yyyy-MM-dd plus whole months, kept on the same day (31 Jan → 28/29 Feb → 31 Mar). */
export function addMonthsYmd(ymd: string, months: number): string {
  // Pure calendar arithmetic on the yyyy-MM-dd text (no clock, no time zone).
  const [y, m, d] = ymd.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lastDay = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(Math.min(d, lastDay))}`;
}

/**
 * Every EMI from the first to the last, with its interest / principal split and the balance
 * left. Paid EMIs show what was actually paid; the rest are worked out on what is still owed.
 * Part payments made before an EMI's date reduce the balance first; a closure ends the loan.
 */
export function buildLoanSchedule(loan: LoanTerms, payments: readonly LoanPayment[], today: string): ScheduleRow[] {
  const r = Math.max(0, Number(loan.annual_rate) || 0) / 1200;
  const n = Math.max(1, Math.floor(loan.tenure_months));
  const emi = round2(loan.emi_amount);
  const flatInterest = round2((loan.principal * Math.max(0, loan.annual_rate)) / 1200);
  const flatPrincipal = round2(loan.principal / n);
  const live = payments.filter((p) => p.amount > 0);
  const emiPaid = new Map<number, LoanPayment>();
  for (const p of live) if (p.kind === "emi" && p.installment_no) emiPaid.set(p.installment_no, p);
  const extras = live
    .filter((p) => p.kind !== "emi")
    .sort((a, b) => a.paid_on.localeCompare(b.paid_on));
  let extraIdx = 0;

  const rows: ScheduleRow[] = [];
  let balance = round2(loan.principal);
  let closed = false;
  let nextMarked = false;
  // Safety stop: a loan whose EMI does not cover the interest would never end.
  for (let k = 1; k <= n + 240 && balance > 0.004 && !closed; k++) {
    const due = addMonthsYmd(loan.first_emi_date, k - 1);
    while (extraIdx < extras.length && extras[extraIdx].paid_on < due) {
      const x = extras[extraIdx++];
      balance = round2(balance - x.principal_amount);
      if (x.kind === "closure") closed = true;
    }
    if (closed || balance <= 0.004) break;

    const paid = emiPaid.get(k) ?? null;
    let interest: number;
    let principal: number;
    let amount: number;
    if (paid) {
      interest = round2(paid.interest_amount);
      principal = round2(Math.min(paid.principal_amount, balance));
      amount = round2(paid.amount);
    } else {
      interest = loan.interest_method === "flat" ? flatInterest : round2(balance * r);
      principal = loan.interest_method === "flat" ? flatPrincipal : round2(emi - interest);
      if (principal <= 0) principal = 0;
      // Last EMI (or the EMI would overshoot): clear what is left.
      if (k >= n || principal >= balance - 0.5) principal = balance;
      amount = round2(principal + interest);
    }
    balance = round2(balance - principal);
    let status: ScheduleStatus;
    if (paid) status = "paid";
    else if (due < today) status = "overdue";
    else if (!nextMarked) status = "next";
    else status = "upcoming";
    if (status === "next") nextMarked = true;
    rows.push({ installment_no: k, due_date: due, emi: amount, interest, principal, balance: Math.max(0, balance), status, payment: paid });
    if (paid && loan.interest_method === "flat" && balance <= 0.004) break;
  }
  // The first unpaid EMI that is not overdue is "next"; if all unpaid ones are overdue, none is.
  return rows;
}

export type LoanSummary = {
  /** Principal still owed. */
  outstanding: number;
  principalPaid: number;
  interestPaid: number;
  totalPaid: number;
  emisPaid: number;
  emisTotal: number;
  overdue: ScheduleRow[];
  overdueAmount: number;
  next: ScheduleRow | null;
  /** Interest still to pay on the schedule. */
  interestLeft: number;
  /** Due date of the last EMI on the schedule. */
  endsOn: string | null;
};

export function summarizeLoan(loan: LoanTerms, payments: readonly LoanPayment[], today: string): LoanSummary {
  const schedule = buildLoanSchedule(loan, payments, today);
  const principalPaid = round2(payments.reduce((s, p) => s + p.principal_amount, 0));
  const interestPaid = round2(payments.reduce((s, p) => s + p.interest_amount, 0));
  const overdue = schedule.filter((r) => r.status === "overdue");
  const unpaid = schedule.filter((r) => r.status !== "paid");
  return {
    outstanding: Math.max(0, round2(loan.principal - principalPaid)),
    principalPaid,
    interestPaid,
    totalPaid: round2(principalPaid + interestPaid),
    emisPaid: schedule.filter((r) => r.status === "paid").length,
    emisTotal: schedule.length,
    overdue,
    overdueAmount: round2(overdue.reduce((s, r) => s + r.emi, 0)),
    next: unpaid.find((r) => r.status === "next") ?? unpaid[0] ?? null,
    interestLeft: round2(unpaid.reduce((s, r) => s + r.interest, 0)),
    endsOn: schedule.length ? schedule[schedule.length - 1].due_date : null,
  };
}

/** Total interest and payable over the whole loan, before any payment (for the new-loan form). */
export function loanTotals(loan: LoanTerms): { totalInterest: number; totalPayable: number; months: number } {
  const rows = buildLoanSchedule(loan, [], "0000-01-01");
  const totalInterest = round2(rows.reduce((s, r) => s + r.interest, 0));
  return { totalInterest, totalPayable: round2(loan.principal + totalInterest), months: rows.length };
}

/** An EMI paid: the interest part (what the schedule says, at most the amount) and the rest principal. */
export function splitLoanPayment(amount: number, interest: number): { principal: number; interest: number } {
  const a = round2(amount);
  const i = round2(Math.min(Math.max(0, interest), a));
  return { principal: round2(a - i), interest: i };
}

export type JournalLine = { accountId: string; debitAmount: number; creditAmount: number };

/** Loan received: Dr Bank (net) · Dr Interest on Loan (fee) · Cr Loan (full amount). */
export function loanDisbursalLines(p: {
  loanAccountId: string;
  bankAccountId: string;
  interestAccountId: string;
  principal: number;
  processingFee: number;
}): JournalLine[] {
  const principal = round2(p.principal);
  const fee = round2(Math.min(Math.max(0, p.processingFee), principal));
  const lines: JournalLine[] = [{ accountId: p.bankAccountId, debitAmount: round2(principal - fee), creditAmount: 0 }];
  if (fee > 0) lines.push({ accountId: p.interestAccountId, debitAmount: fee, creditAmount: 0 });
  lines.push({ accountId: p.loanAccountId, debitAmount: 0, creditAmount: principal });
  return lines.filter((l) => l.debitAmount > 0 || l.creditAmount > 0);
}

/** EMI / part payment / closure: Dr Loan (principal) · Dr Interest on Loan (interest) · Cr Bank (amount). */
export function loanPaymentLines(p: {
  loanAccountId: string;
  bankAccountId: string;
  interestAccountId: string;
  principal: number;
  interest: number;
}): JournalLine[] {
  const principal = round2(p.principal);
  const interest = round2(p.interest);
  const lines: JournalLine[] = [];
  if (principal > 0) lines.push({ accountId: p.loanAccountId, debitAmount: principal, creditAmount: 0 });
  if (interest > 0) lines.push({ accountId: p.interestAccountId, debitAmount: interest, creditAmount: 0 });
  lines.push({ accountId: p.bankAccountId, debitAmount: 0, creditAmount: round2(principal + interest) });
  return lines;
}

const inr = (n: number) => `Rs ${round2(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** voucher_entries.description for a loan posting (shown in the Day Book and the bank ledger). */
export function loanVoucherDescription(
  kind: "disbursal" | LoanPaymentKind,
  loanName: string,
  p: { installment_no?: number | null; tenure?: number; principal?: number; interest?: number; fee?: number; note?: string },
): string {
  const note = p.note?.trim() ? ` — ${p.note.trim()}` : "";
  let text: string;
  if (kind === "disbursal") {
    text = `${LOAN_VOUCHER_PREFIX}received: ${loanName}${p.fee ? ` (processing fee ${inr(p.fee)})` : ""}`;
  } else if (kind === "emi") {
    text = `${LOAN_VOUCHER_PREFIX}EMI ${p.installment_no ?? ""}${p.tenure ? `/${p.tenure}` : ""}: ${loanName} — principal ${inr(p.principal ?? 0)}, interest ${inr(p.interest ?? 0)}`;
  } else if (kind === "part_payment") {
    text = `${LOAN_VOUCHER_PREFIX}part payment: ${loanName} — principal ${inr(p.principal ?? 0)}${p.interest ? `, charges ${inr(p.interest)}` : ""}`;
  } else {
    text = `${LOAN_VOUCHER_PREFIX}closed: ${loanName} — principal ${inr(p.principal ?? 0)}${p.interest ? `, interest/charges ${inr(p.interest)}` : ""}`;
  }
  return `${text}${note}`.slice(0, 500);
}

export const isLoanVoucherDescription = (d: string | null | undefined) =>
  /^Loan (received|EMI|part payment|closed)\b/.test(String(d ?? ""));
