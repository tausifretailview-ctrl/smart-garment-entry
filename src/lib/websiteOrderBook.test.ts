import { describe, expect, it } from "vitest";
import {
  isWebsiteOrder,
  orderNeedsApproval,
  orderQtyByVariant,
  orderReadyToBill,
  orderStockNote,
  parseWebsiteOrderMessage,
  reservedQtyByVariant,
} from "./websiteOrderBook";
import { websiteEnquiryBillPrefill } from "./websiteEnquiryBill";

const V1 = "11111111-1111-1111-1111-111111111111";
const V2 = "22222222-2222-2222-2222-222222222222";
const MSG =
  "STORE ORDER · EN-101 M x2 @₹999; EN-202 x1 @₹1,500 · Code DIWALI -₹200 · Total ₹3,298 · Pay UPI — paid in full · Paid now ₹3,298 · UTR 123456789012 · Ship: 12 MG Road, Pune · PIN 411001" +
  ` [v:${V1}] [v:${V2}]`;

describe("website order book", () => {
  it("reads the saved order text", () => {
    const o = parseWebsiteOrderMessage(MSG);
    expect(o.lines).toEqual([
      { text: "EN-101 M", qty: 2, price: "₹999" },
      { text: "EN-202", qty: 1, price: "₹1,500" },
    ]);
    expect(o.total).toBe("₹3,298");
    expect(o.payment).toBe("UPI — paid in full");
    expect(o.paidNow).toBe("₹3,298");
    expect(o.utr).toBe("123456789012");
    expect(o.address).toBe("12 MG Road, Pune");
    expect(o.pincode).toBe("411001");
    expect(o.savings).toEqual(["Code DIWALI -₹200"]);
  });

  it("knows orders from enquiries", () => {
    expect(isWebsiteOrder({ kind: "enquiry", message: MSG })).toBe(true);
    expect(isWebsiteOrder({ kind: "order", message: null })).toBe(true);
    expect(isWebsiteOrder({ kind: "enquiry", message: "[EN-1] Kurti · size M" })).toBe(false);
  });

  it("holds stock only for open orders and reserved lines", () => {
    const lines = [
      { variant_id: V1, qty: 2, reserved: true },
      { variant_id: V2, qty: 1, reserved: false },
    ];
    expect(
      reservedQtyByVariant([
        { status: "new", order_lines: lines },
        { status: "contacted", order_lines: [{ variant_id: V1, qty: 1 }] },
        { status: "converted", order_lines: lines },
        { status: "closed", order_lines: lines },
      ]),
    ).toEqual({ [V1]: 3 });
    expect(orderStockNote({ status: "new", order_lines: lines }).text).toBe("2 pcs held for this order");
    expect(orderStockNote({ status: "new", order_lines: null }).text).toBe("Stock not held (older order)");
    expect(orderStockNote({ status: "closed", order_lines: lines }).tone).toBe("slate");
    expect(orderQtyByVariant({ order_lines: lines })).toEqual({ [V1]: 2, [V2]: 1 });
  });

  it("bills only after the payment is approved", () => {
    expect(orderNeedsApproval("new")).toBe(true);
    expect(orderReadyToBill("new")).toBe(false);
    expect(orderNeedsApproval("contacted")).toBe(false);
    expect(orderReadyToBill("contacted")).toBe(true);
    expect(orderReadyToBill("converted")).toBe(false);
    expect(orderStockNote({ status: "contacted", order_lines: [{ variant_id: V1, qty: 1 }] }).text).toBe(
      "1 pc held · make bill to take stock out",
    );
  });

  it("bills the ordered qty per barcode in POS", () => {
    const prefill = websiteEnquiryBillPrefill({
      customer_name: "Asha",
      customer_phone: "9876543210",
      message: MSG,
      barcode: "890001",
      booked_pieces: [
        { variant_id: V1, barcode: "890001" },
        { variant_id: V2, barcode: "890002" },
      ],
      order_lines: [
        { variant_id: V1, qty: 2 },
        { variant_id: V2, qty: 1 },
      ],
    });
    expect(prefill.barcodes).toEqual(["890001", "890002"]);
    expect(prefill.qtyByBarcode).toEqual({ "890001": 2, "890002": 1 });
  });
});
