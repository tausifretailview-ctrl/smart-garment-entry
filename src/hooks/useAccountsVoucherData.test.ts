import { describe, expect, it } from "vitest";
import { accountsPartiesNeeded, accountsVouchersNeeded } from "@/hooks/useAccountsVoucherData";

describe("accountsPartiesNeeded", () => {
  it("full Payments page: customers and bills only while Customer Receipts is open", () => {
    expect(accountsPartiesNeeded("customer-payment", false, false)).toBe(false);
    expect(accountsPartiesNeeded("customer-payment", false, true)).toBe(true);
  });
  it("other tabs never load them unless asked for all parties", () => {
    expect(accountsPartiesNeeded("supplier-payment", false, true)).toBe(false);
    expect(accountsPartiesNeeded("expenses", false, undefined)).toBe(false);
    expect(accountsPartiesNeeded("employee-salary", true, false)).toBe(true);
  });
  it("callers that don't say keep loading them on Customer Payment", () => {
    expect(accountsPartiesNeeded("customer-payment", false, undefined)).toBe(true);
  });
});

describe("accountsVouchersNeeded", () => {
  it("full Payments page: Customer Payment reads receipts with its own query", () => {
    expect(accountsVouchersNeeded("customer-payment", false)).toBe(false);
    expect(accountsVouchersNeeded("customer-payment", true)).toBe(false);
  });
  it("other tabs and other callers keep the voucher list", () => {
    expect(accountsVouchersNeeded("supplier-payment", false)).toBe(true);
    expect(accountsVouchersNeeded("expenses", true)).toBe(true);
    expect(accountsVouchersNeeded("customer-payment", undefined)).toBe(true);
  });
});
