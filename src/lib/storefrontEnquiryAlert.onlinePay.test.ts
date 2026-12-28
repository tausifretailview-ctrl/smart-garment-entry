import { describe, expect, it } from "vitest";
import { isOnlinePayStoreOrder, storefrontEnquiryAlert } from "./storefrontEnquiryAlert";

describe("online-pay website orders (SQL 230)", () => {
  it("knows a Pay online order from a QR order", () => {
    expect(isOnlinePayStoreOrder("STORE ORDER · A x1 · Total ₹3,500 · Pay ₹3,500 online")).toBe(true);
    expect(isOnlinePayStoreOrder("STORE ORDER · A x1 · Total ₹3,500 · UPI ref 123456789012")).toBe(false);
    expect(isOnlinePayStoreOrder("Enquiry · Pay ₹5 online")).toBe(false);
  });

  it("says Paid website order once the gateway confirmed", () => {
    const row = { id: "1", customer_name: "Asha", message: "STORE ORDER · A x1 · Pay ₹5 online", online_paid_amount: 5 };
    expect(storefrontEnquiryAlert(row).title).toBe("Paid website order · Asha");
    expect(storefrontEnquiryAlert({ ...row, online_paid_amount: null }).title).toBe("New website order · Asha");
  });
});

import { enquiryKindNote, isUnpaidWebsiteOrder } from "./storefrontRequests";

describe("unpaid online order in the Enquiries tab", () => {
  const now = new Date("2026-12-27T20:00:00Z");
  it("says pieces are kept while the 30 minutes run, then free", () => {
    const row = { kind: "order", status: "awaiting_payment", hold_until: "2026-12-27T20:20:00Z" };
    expect(isUnpaidWebsiteOrder(row)).toBe(true);
    expect(enquiryKindNote(row, undefined, now)?.text).toMatch(/^Payment not completed · pieces kept till /);
    expect(enquiryKindNote({ ...row, hold_until: "2026-12-27T19:50:00Z" }, undefined, now)?.text).toBe(
      "Payment not completed · pieces free again",
    );
    expect(isUnpaidWebsiteOrder({ kind: "order", status: "new" })).toBe(false);
  });
});
