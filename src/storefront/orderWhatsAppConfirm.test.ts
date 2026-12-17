import { describe, expect, it } from "vitest";
import * as PDFLib from "pdf-lib";
import { buildEllaOrderMessage } from "./ellaOrder";
import type { EllaCartLine } from "./ellaCart";
import {
  buildOrderConfirmText,
  cleanOrderRef,
  parseStoreOrder,
  pdfSafe,
  shopperWhatsAppNumber,
} from "../../supabase/functions/_shared/storefrontOrderConfirm";
import { buildOrderConfirmPdf } from "../../supabase/functions/_shared/storefrontOrderPdf";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const V1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const cart: EllaCartLine[] = [
  { key: "a", productId: P1, variantId: V1, code: "KUR101", name: "Navy Kurti", size: "M", price: 1299, priceLabel: "₹1,299", qty: 2, maxQty: 5 },
  { key: "b", productId: P2, variantId: null, code: "DUP7", name: "Silk Dupatta", size: null, price: 499, priceLabel: "₹499", qty: 1, maxQty: null },
];
const customer = { customerName: "Asha Patel", customerPhone: "9876543210", address: "12, MG Road, Near Station, Surat", pincode: "395003" };
const lines = cart.map((l) => ({ productId: l.productId, code: l.code, size: l.size, qty: l.qty, priceLabel: l.priceLabel }));

describe("website order WhatsApp confirmation", () => {
  const saved = buildEllaOrderMessage({
    cart,
    total: 2997,
    method: "advance",
    customer,
    upiReference: "123456789012",
    savings: { offerCode: "DIWALI", codeDiscount: 100, pointsRedeemed: 0, pointsAmount: 0 },
  });

  it("reads the saved order back when the browser's lines rebuild it", () => {
    const order = parseStoreOrder(saved, lines);
    expect(order).not.toBeNull();
    expect(order!.total).toBe("₹2,997");
    expect(order!.payment).toBe("30% advance (UPI)");
    expect(order!.paidNow).toBe("₹899");
    expect(order!.dueLater).toBe("₹2,098");
    expect(order!.utr).toBe("123456789012");
    expect(order!.address).toBe("12, MG Road, Near Station, Surat");
    expect(order!.pincode).toBe("395003");
    expect(order!.savings).toEqual(["Code DIWALI -₹100"]);
  });

  it("refuses lines that are not the saved order", () => {
    expect(parseStoreOrder(saved, [{ ...lines[0], qty: 3 }, lines[1]])).toBeNull();
    expect(parseStoreOrder(saved, [lines[0]])).toBeNull();
    expect(parseStoreOrder("Hi, is this in stock?", lines)).toBeNull();
  });

  it("builds the text with product names from the shop", () => {
    const order = parseStoreOrder(saved, lines)!;
    const text = buildOrderConfirmText({
      shopName: "Ella Studio",
      shopPhone: "9800000000",
      customerName: "Asha Patel",
      orderRef: "EN-261217-03",
      order,
      names: { [P1]: "Navy Kurti" },
    });
    expect(text).toContain("Hi Asha, thank you for your order with *Ella Studio*.");
    expect(text).toContain("*Order confirmed - EN-261217-03*");
    expect(text).toContain("1. Navy Kurti (KUR101) · Size M × 2 · ₹1,299");
    expect(text).toContain("2. DUP7 × 1 · ₹499");
    expect(text).toContain("Balance: ₹2,098");
    expect(text).toContain("Deliver to: 12, MG Road, Near Station, Surat - 395003");
  });

  it("helpers", () => {
    expect(shopperWhatsAppNumber("9876543210")).toBe("919876543210");
    expect(shopperWhatsAppNumber("09876543210")).toBe("919876543210");
    expect(shopperWhatsAppNumber("971501234567")).toBe("971501234567");
    expect(cleanOrderRef("EN-261217-03")).toBe("EN-261217-03");
    expect(cleanOrderRef("<script>")).toBe("");
    expect(pdfSafe("₹1,299 × 2 — नमस्ते")).toBe("Rs. 1,299 x 2 -");
  });

  it("makes a PDF", async () => {
    const order = parseStoreOrder(saved, lines)!;
    const b64 = await buildOrderConfirmPdf(PDFLib, {
      shopName: "Ella Studio",
      shopAddress: "Ring Road, Surat",
      shopPhone: "9800000000",
      shopGst: "24ABCDE1234F1Z5",
      customerName: "Asha Patel",
      customerPhone: "9876543210",
      orderRef: "EN-261217-03",
      orderDate: new Date("2026-12-17T06:00:00Z"),
      order,
      names: { [P1]: "Navy Kurti" },
    });
    const bytes = Buffer.from(b64, "base64");
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    const loaded = await PDFLib.PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBe(1);
  });
});
