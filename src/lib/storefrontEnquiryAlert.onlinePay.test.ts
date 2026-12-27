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
