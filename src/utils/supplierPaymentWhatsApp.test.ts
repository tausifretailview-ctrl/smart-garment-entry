import { describe, expect, it } from "vitest";
import { buildSupplierPaymentWhatsAppMessage, supplierPaymentWhatsAppUrl } from "./supplierPaymentWhatsApp";

const base = {
  voucherNumber: "PAY/26-27/6823",
  voucherDate: "2026-12-02",
  supplierName: "Am Traders",
  paidAmount: 6300,
  paymentMethod: "bank_transfer",
};

describe("buildSupplierPaymentWhatsAppMessage", () => {
  it("names the bill, amount, mode and bank reference", () => {
    const msg = buildSupplierPaymentWhatsAppMessage({
      ...base,
      billNumber: "INV-55",
      description: "Payment for Bill: INV-55 | Supplier: AM | Transaction ID: UTR123",
      shopName: "Demo Shop",
    });
    expect(msg).toContain("*PAYMENT ADVICE*");
    expect(msg).toContain("Payment No: PAY/26-27/6823");
    expect(msg).toContain("Date: 02/12/2026");
    expect(msg).toContain("Supplier: AM TRADERS");
    expect(msg).toContain("Against: Bill INV-55");
    expect(msg).toContain("Paid Amount: ₹6,300");
    expect(msg).toContain("Payment Mode: BANK TRANSFER");
    expect(msg).toContain("Ref / Txn ID: UTR123");
    expect(msg).toContain("From: Demo Shop");
    expect(msg).not.toContain("Discount");
  });

  it("says advance when there is no bill, and shows a discount", () => {
    const msg = buildSupplierPaymentWhatsAppMessage({ ...base, discountAmount: 200 });
    expect(msg).toContain("Against: Advance / On account");
    expect(msg).toContain("Discount: ₹200");
  });
});

describe("supplierPaymentWhatsAppUrl", () => {
  it("is null without a phone and a wa.me link with one", () => {
    expect(supplierPaymentWhatsAppUrl(base)).toBeNull();
    const url = supplierPaymentWhatsAppUrl({ ...base, supplierPhone: "9876543210" });
    expect(url).toMatch(/^https:\/\/wa\.me\/\d{10,}\?text=/);
  });
});
