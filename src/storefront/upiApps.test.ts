import { describe, expect, it } from "vitest";
import { buildUpiAppLink, isPhoneBrowser, parseSavedWebsiteOrder } from "./upiApps";
import { buildEllaOrderMessage } from "./ellaOrder";

const pay = { upiId: "SHOP@OKICICI", payeeName: "Ella Noor", amount: 7600, note: "Order TW-22" };
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";

describe("UPI app links", () => {
  it("opens each app with the shop's UPI ID and amount", () => {
    expect(buildUpiAppLink("phonepe", pay, ANDROID)).toMatch(/^phonepe:\/\/pay\?pa=SHOP%40OKICICI&pn=Ella%20Noor&am=7600\.00&cu=INR/);
    expect(buildUpiAppLink("paytm", pay, ANDROID)).toMatch(/^paytmmp:\/\/pay\?pa=SHOP%40OKICICI/);
    expect(buildUpiAppLink("gpay", pay, ANDROID)).toMatch(/^tez:\/\/upi\/pay\?pa=/);
    expect(buildUpiAppLink("gpay", pay, IPHONE)).toMatch(/^gpay:\/\/upi\/pay\?pa=/);
    expect(buildUpiAppLink("any", pay, ANDROID)).toMatch(/^upi:\/\/pay\?pa=/);
  });

  it("gives nothing without a UPI ID", () => {
    expect(buildUpiAppLink("phonepe", { ...pay, upiId: " " })).toBe("");
  });

  it("knows a phone from a computer", () => {
    expect(isPhoneBrowser(ANDROID)).toBe(true);
    expect(isPhoneBrowser(IPHONE)).toBe(true);
    expect(isPhoneBrowser("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131 Safari/537.36")).toBe(false);
  });
});

describe("order saved before the UPI app opens", () => {
  it("is shown again after a reload for 30 minutes only", () => {
    const now = 1_800_000_000_000;
    const raw = JSON.stringify({ ref: "EN-1", waHref: "https://wa.me/1", payApp: "gpay", amount: 10, savedAt: now - 60_000 });
    expect(parseSavedWebsiteOrder(raw, now)).toMatchObject({ ref: "EN-1", payApp: "gpay", amount: 10 });
    expect(parseSavedWebsiteOrder(raw, now + 31 * 60_000)).toBeNull();
    expect(parseSavedWebsiteOrder("not json", now)).toBeNull();
  });

  it("does not claim the money was paid in the shop's order text", () => {
    const msg = buildEllaOrderMessage({
      cart: [{ productId: "p", variantId: null, code: "TW-22", name: "TW-22", size: "L", qty: 1, price: 7600, priceLabel: "₹7,600" } as never],
      total: 7600,
      method: "upi",
      customer: { customerName: "A", customerPhone: "9999999999", address: "Some street, Mumbai", pincode: "400008" },
      payAppLabel: "PhonePe",
    });
    expect(msg).toContain("by UPI in PhonePe (not checked - see bank)");
    expect(msg).not.toContain("Paid now");
  });
});
