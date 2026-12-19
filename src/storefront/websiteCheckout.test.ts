import { describe, expect, it } from "vitest";
import {
  gatewayReturnSaysPaid,
  isPhoneBrowser,
  parseCheckoutDraft,
  parseSavedWebsiteOrder,
} from "./websiteCheckout";
import { buildEllaOrderMessage } from "./ellaOrder";
import {
  onlinePayAmountFromOrder,
  safeStoreReturnUrl,
  websiteGatewayFor,
} from "../../supabase/functions/_shared/websiteOrderPayment";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";
const NOW = 1_800_000_000_000;

const cart = [
  { productId: "p", variantId: null, code: "TW-22", name: "TW-22", size: "L", qty: 1, price: 7600, priceLabel: "₹7,600" } as never,
];
const customer = { customerName: "A", customerPhone: "9999999999", address: "Some street, Mumbai", pincode: "400008" };

describe("website checkout on a phone", () => {
  it("knows a phone from a computer", () => {
    expect(isPhoneBrowser(ANDROID)).toBe(true);
    expect(isPhoneBrowser("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131 Safari/537.36")).toBe(false);
  });

  it("shows the placed order again after a reload, for 30 minutes", () => {
    const raw = JSON.stringify({ ref: "EN-1", waHref: "https://wa.me/1", paymentUrl: "https://rzp.io/l/x", amount: 10, savedAt: NOW - 60_000 });
    expect(parseSavedWebsiteOrder(raw, NOW)).toMatchObject({ ref: "EN-1", paymentUrl: "https://rzp.io/l/x", amount: 10 });
    expect(parseSavedWebsiteOrder(raw, NOW + 31 * 60_000)).toBeNull();
    expect(parseSavedWebsiteOrder("not json", NOW)).toBeNull();
    expect(parseSavedWebsiteOrder(JSON.stringify({ ref: "EN-1", paymentUrl: "javascript:x", savedAt: NOW }), NOW)?.paymentUrl).toBeNull();
  });

  it("keeps the checkout details while paying", () => {
    const draft = { step: "payment", customerName: "Aisha", customerPhone: "9876543210", address: "Flat 2", pincode: "400008", savedAt: NOW };
    expect(parseCheckoutDraft(JSON.stringify(draft), NOW)).toMatchObject({ step: "payment", customerName: "Aisha" });
    expect(parseCheckoutDraft(JSON.stringify({ ...draft, step: "done" }), NOW)).toBeNull();
  });

  it("reads the gateway's 'paid' return", () => {
    expect(gatewayReturnSaysPaid("?razorpay_payment_link_status=paid&razorpay_payment_id=pay_1")).toBe(true);
    expect(gatewayReturnSaysPaid("?razorpay_payment_link_status=cancelled")).toBe(false);
  });
});

describe("payment link for a website order", () => {
  it("order text says what is still to pay online, not 'Paid now'", () => {
    const msg = buildEllaOrderMessage({ cart, total: 7600, method: "upi", customer, payOnline: true });
    expect(msg).toContain("Pay ₹7,600 online");
    expect(msg).not.toContain("Paid now");
    expect(onlinePayAmountFromOrder(msg)).toBe(7600);
  });

  it("a 30% advance order asks only the advance online", () => {
    const msg = buildEllaOrderMessage({ cart, total: 10000, method: "advance", customer, payOnline: true });
    expect(onlinePayAmountFromOrder(msg)).toBe(3000);
  });

  it("a QR / UPI ID order has no online amount", () => {
    const msg = buildEllaOrderMessage({ cart, total: 7600, method: "upi", customer, upiReference: "123456789012" });
    expect(msg).toContain("Paid now ₹7,600");
    expect(onlinePayAmountFromOrder(msg)).toBeNull();
  });

  it("offers a gateway on the website only with live keys", () => {
    const secrets = { razorpay_key_secret: "s", phonepe_salt_key: "k" };
    expect(websiteGatewayFor({ razorpay_enabled: true, razorpay_key_id: "rzp_live_abc" }, secrets)).toBe("razorpay");
    expect(websiteGatewayFor({ razorpay_enabled: true, razorpay_key_id: "rzp_test_abc" }, secrets)).toBeNull();
    expect(websiteGatewayFor({ phonepe_enabled: true, phonepe_environment: "sandbox", phonepe_merchant_id: "M" }, secrets)).toBeNull();
    expect(websiteGatewayFor({ phonepe_enabled: true, phonepe_environment: "production", phonepe_merchant_id: "M" }, secrets)).toBe("phonepe");
    expect(websiteGatewayFor({ razorpay_enabled: true, razorpay_key_id: "rzp_live_abc" }, null)).toBeNull();
  });

  it("returns only to the shop's own store pages", () => {
    expect(safeStoreReturnUrl("https://app.inventoryshop.in/ella-noor/store", null)).toBeTruthy();
    expect(safeStoreReturnUrl("https://www.ellanoor.in/", "ellanoor.in")).toBeTruthy();
    expect(safeStoreReturnUrl("https://evil.example/", "ellanoor.in")).toBeNull();
    expect(safeStoreReturnUrl("http://app.inventoryshop.in/x", null)).toBeNull();
  });
});
