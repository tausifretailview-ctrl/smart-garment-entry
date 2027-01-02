import { describe, expect, it } from "vitest";
import {
  paidPaymentOfLink,
  paymentForOrder,
  phonepeStatusPaid,
  recheckDue,
} from "../../supabase/functions/_shared/websitePaymentRecheckRules";

const at = (iso: string) => new Date(iso).getTime();

describe("website payment recheck rules", () => {
  it("checks a fresh open payment every run, an older one once an hour, never after a day", () => {
    const now = at("2027-01-02T10:20:00Z");
    expect(recheckDue(now - 60_000, now)).toBe(false); // popup may still be open
    expect(recheckDue(now - 5 * 60_000, now)).toBe(true);
    expect(recheckDue(now - 80 * 60_000, now)).toBe(true);
    expect(recheckDue(now - 3 * 60 * 60_000, now)).toBe(false); // 10:20 is not the hour's first run
    expect(recheckDue(at("2027-01-02T07:00:00Z"), at("2027-01-02T10:00:30Z"))).toBe(true);
    expect(recheckDue(now - 25 * 60 * 60_000, now)).toBe(false);
  });

  it("takes only a payment of that order for the full amount", () => {
    const items = [
      { id: "pay_failed1", order_id: "order_A", status: "failed", amount: 320000 },
      { id: "pay_other", order_id: "order_B", status: "captured", amount: 320000 },
      { id: "pay_small", order_id: "order_A", status: "captured", amount: 100 },
      { id: "pay_auth", order_id: "order_A", status: "authorized", amount: 320000 },
      { id: "pay_ok", order_id: "order_A", status: "captured", amount: 320000 },
    ];
    expect(paymentForOrder(items, "order_A", 320000)).toEqual({ id: "pay_ok", status: "captured" });
    expect(paymentForOrder(items.slice(0, 4), "order_A", 320000)).toEqual({ id: "pay_auth", status: "authorized" });
    expect(paymentForOrder(items.slice(0, 3), "order_A", 320000)).toBeNull();
    expect(paymentForOrder(null, "order_A", 320000)).toBeNull();
  });

  it("reads a paid Razorpay payment link", () => {
    const link = { status: "paid", amount_paid: 320000, payments: [{ payment_id: "pay_L1", status: "captured" }] };
    expect(paidPaymentOfLink(link, 320000)).toBe("pay_L1");
    expect(paidPaymentOfLink({ ...link, status: "created" }, 320000)).toBeNull();
    expect(paidPaymentOfLink({ ...link, amount_paid: 100 }, 320000)).toBeNull();
    expect(paidPaymentOfLink({ ...link, payments: [] }, 320000)).toBeNull();
  });

  it("reads a PhonePe status answer", () => {
    const ok = { success: true, code: "PAYMENT_SUCCESS", data: { merchantTransactionId: "W1", transactionId: "T99", amount: 320000 } };
    expect(phonepeStatusPaid(ok, "W1", 320000)).toBe("T99");
    expect(phonepeStatusPaid({ ...ok, code: "PAYMENT_PENDING" }, "W1", 320000)).toBeNull();
    expect(phonepeStatusPaid(ok, "W2", 320000)).toBeNull();
    expect(phonepeStatusPaid(ok, "W1", 100)).toBeNull();
  });
});
