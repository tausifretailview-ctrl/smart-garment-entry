import { describe, expect, it } from "vitest";
import { buildPaymentReceiptWhatsAppMessage, paymentReceiptWhatsAppUrl } from "./paymentReceiptWhatsApp";

const receipt = {
  voucherNumber: "RCP/26-27/80",
  voucherDate: "2026-12-10",
  customerName: "Ark Premium Footwear",
  customerPhone: "98765 43210",
  invoiceNumber: "INV/26-27/59",
  invoiceAmount: 25000,
  paidAmount: 10000,
  currentBalance: 15000,
  paymentMethod: "upi",
  paymentDescription: "Payment received | Transaction ID: 4589",
};

describe("payment receipt WhatsApp (receipt history row button)", () => {
  it("builds the receipt text", () => {
    const msg = buildPaymentReceiptWhatsAppMessage(receipt);
    expect(msg).toContain("Receipt No: RCP/26-27/80");
    expect(msg).toContain("Date: 10/12/2026");
    expect(msg).toContain("Customer: ARK PREMIUM FOOTWEAR");
    expect(msg).toContain("Paid Amount: ₹10,000");
    expect(msg).toContain("Balance: ₹15,000");
    expect(msg).toContain("Payment Mode: UPI\nRef / Txn ID: 4589");
  });

  it("adds 91 to an Indian mobile and keeps a +country number", () => {
    expect(paymentReceiptWhatsAppUrl(receipt)).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(paymentReceiptWhatsAppUrl({ ...receipt, customerPhone: "+971501234567" })).toMatch(/^https:\/\/wa\.me\/971501234567\?/);
  });

  it("gives no link without a phone", () => {
    expect(paymentReceiptWhatsAppUrl({ ...receipt, customerPhone: "" })).toBeNull();
  });
});
