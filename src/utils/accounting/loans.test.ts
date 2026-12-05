import { describe, expect, it } from "vitest";
import {
  addMonthsYmd,
  buildLoanSchedule,
  computeEmi,
  isLoanVoucherDescription,
  loanDisbursalLines,
  loanPaymentLines,
  loanTotals,
  loanVoucherDescription,
  splitLoanPayment,
  summarizeLoan,
  type LoanPayment,
  type LoanTerms,
} from "./loans";

const loan: LoanTerms = {
  principal: 500000,
  annual_rate: 10.5,
  tenure_months: 36,
  interest_method: "reducing",
  emi_amount: 16251,
  first_emi_date: "2026-01-31",
};

const sum = (lines: { debitAmount: number; creditAmount: number }[]) => ({
  dr: Math.round(lines.reduce((s, l) => s + l.debitAmount, 0) * 100) / 100,
  cr: Math.round(lines.reduce((s, l) => s + l.creditAmount, 0) * 100) / 100,
});

describe("computeEmi", () => {
  it("matches the bank formula (reducing balance)", () => {
    expect(computeEmi(500000, 10.5, 36)).toBe(16251);
    expect(computeEmi(100000, 12, 12)).toBe(8885);
  });
  it("splits evenly with no interest, and adds flat interest up front", () => {
    expect(computeEmi(120000, 0, 12)).toBe(10000);
    expect(computeEmi(100000, 10, 12, "flat")).toBe(9167);
    expect(computeEmi(0, 10, 12)).toBe(0);
  });
});

describe("addMonthsYmd", () => {
  it("keeps the day, clamped to the month end", () => {
    expect(addMonthsYmd("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsYmd("2026-01-31", 2)).toBe("2026-03-31");
    expect(addMonthsYmd("2027-11-05", 3)).toBe("2028-02-05");
  });
});

describe("buildLoanSchedule", () => {
  it("lists every EMI and ends at zero", () => {
    const rows = buildLoanSchedule(loan, [], "2026-01-01");
    expect(rows).toHaveLength(36);
    expect(rows[0]).toMatchObject({ installment_no: 1, due_date: "2026-01-31", interest: 4375, principal: 11876, status: "next" });
    expect(rows[1].status).toBe("upcoming");
    expect(rows[35].balance).toBe(0);
    const principal = rows.reduce((s, r) => s + r.principal, 0);
    expect(Math.round(principal * 100) / 100).toBe(500000);
    expect(loanTotals(loan).totalInterest).toBeCloseTo(85045.32, 2);
  });

  it("marks past unpaid EMIs overdue and the first coming one next", () => {
    const rows = buildLoanSchedule(loan, [], "2026-03-10");
    expect(rows.slice(0, 3).map((r) => r.status)).toEqual(["overdue", "overdue", "next"]);
    expect(rows[3].status).toBe("upcoming");
  });

  it("uses what was actually paid for paid EMIs", () => {
    const paid: LoanPayment[] = [
      { id: "p1", kind: "emi", installment_no: 1, paid_on: "2026-01-31", amount: 16251, principal_amount: 11876, interest_amount: 4375 },
    ];
    const rows = buildLoanSchedule(loan, paid, "2026-02-10");
    expect(rows[0]).toMatchObject({ status: "paid", balance: 488124 });
    expect(rows[0].payment?.id).toBe("p1");
    expect(rows[1].status).toBe("next");
    const s = summarizeLoan(loan, paid, "2026-02-10");
    expect(s).toMatchObject({ outstanding: 488124, interestPaid: 4375, emisPaid: 1, overdueAmount: 0 });
    expect(s.next?.installment_no).toBe(2);
  });

  it("shortens the loan after a part payment", () => {
    const part: LoanPayment[] = [
      { id: "x", kind: "part_payment", installment_no: null, paid_on: "2026-01-15", amount: 100000, principal_amount: 100000, interest_amount: 0 },
    ];
    const rows = buildLoanSchedule(loan, part, "2026-01-01");
    expect(rows.length).toBeLessThan(36);
    expect(rows[0].interest).toBe(3500);
    expect(rows[rows.length - 1].balance).toBe(0);
  });

  it("stops at a closure", () => {
    const pays: LoanPayment[] = [
      { id: "c", kind: "closure", installment_no: null, paid_on: "2026-02-10", amount: 492000, principal_amount: 488124, interest_amount: 3876 },
      { id: "p1", kind: "emi", installment_no: 1, paid_on: "2026-01-31", amount: 16251, principal_amount: 11876, interest_amount: 4375 },
    ];
    const rows = buildLoanSchedule(loan, pays, "2026-03-10");
    expect(rows).toHaveLength(1);
    expect(summarizeLoan(loan, pays, "2026-03-10")).toMatchObject({ outstanding: 0, overdue: [] });
  });

  it("flat interest charges the same interest every month", () => {
    const flat: LoanTerms = { ...loan, principal: 120000, annual_rate: 12, tenure_months: 12, interest_method: "flat", emi_amount: 11200 };
    const rows = buildLoanSchedule(flat, [], "2026-01-01");
    expect(rows).toHaveLength(12);
    expect(new Set(rows.map((r) => r.interest))).toEqual(new Set([1200]));
    expect(rows[11].balance).toBe(0);
  });
});

describe("postings", () => {
  it("splits an EMI: interest first, the rest principal", () => {
    expect(splitLoanPayment(16251, 4375)).toEqual({ principal: 11876, interest: 4375 });
    expect(splitLoanPayment(1000, 4375)).toEqual({ principal: 0, interest: 1000 });
  });

  it("loan received: Dr bank (net) + Dr interest (fee) / Cr loan", () => {
    const lines = loanDisbursalLines({ loanAccountId: "L", bankAccountId: "B", interestAccountId: "I", principal: 500000, processingFee: 5000 });
    expect(lines).toEqual([
      { accountId: "B", debitAmount: 495000, creditAmount: 0 },
      { accountId: "I", debitAmount: 5000, creditAmount: 0 },
      { accountId: "L", debitAmount: 0, creditAmount: 500000 },
    ]);
    expect(sum(lines).dr).toBe(sum(lines).cr);
    expect(loanDisbursalLines({ loanAccountId: "L", bankAccountId: "B", interestAccountId: "I", principal: 1000, processingFee: 0 })).toHaveLength(2);
  });

  it("EMI paid: Dr loan (principal) + Dr interest / Cr bank", () => {
    const lines = loanPaymentLines({ loanAccountId: "L", bankAccountId: "B", interestAccountId: "I", principal: 11876, interest: 4375 });
    expect(lines).toEqual([
      { accountId: "L", debitAmount: 11876, creditAmount: 0 },
      { accountId: "I", debitAmount: 4375, creditAmount: 0 },
      { accountId: "B", debitAmount: 0, creditAmount: 16251 },
    ]);
    expect(sum(lines).dr).toBe(sum(lines).cr);
  });

  it("names loan vouchers so the third-party screen can leave them alone", () => {
    const d = loanVoucherDescription("emi", "HDFC Business Loan", { installment_no: 3, tenure: 36, principal: 12084.74, interest: 4166.26 });
    expect(d).toBe("Loan EMI 3/36: HDFC Business Loan — principal Rs 12,084.74, interest Rs 4,166.26");
    expect(isLoanVoucherDescription(d)).toBe(true);
    expect(isLoanVoucherDescription(loanVoucherDescription("disbursal", "X", {}))).toBe(true);
    expect(isLoanVoucherDescription("Loaned to brother")).toBe(false);
    expect(isLoanVoucherDescription(null)).toBe(false);
  });
});
