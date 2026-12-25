import { describe, expect, it } from "vitest";
import { razorpayFailureText, razorpayTestRequested } from "./razorpayCheckout";
import { parseSavedWebsiteOrder } from "./websiteCheckout";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe("razorpayTestRequested", () => {
  it("is remembered for the tab after ?paytest=1 and cleared by ?paytest=0", () => {
    const storage = memoryStorage();
    expect(razorpayTestRequested("", storage)).toBe(false);
    expect(razorpayTestRequested("?paytest=1", storage)).toBe(true);
    expect(razorpayTestRequested("?p=2", storage)).toBe(true);
    expect(razorpayTestRequested("?paytest=0", storage)).toBe(false);
    expect(razorpayTestRequested("", storage)).toBe(false);
  });
});

describe("razorpayFailureText", () => {
  it("shows Razorpay's reason when there is one", () => {
    expect(razorpayFailureText({ error: { description: "Card declined" } })).toBe("Payment failed: Card declined");
    expect(razorpayFailureText(null)).toBe("Payment failed. Please try again.");
  });
});

describe("saved order with a Razorpay popup order", () => {
  it("keeps a valid popup order and the paid flag, drops a bad one", () => {
    const base = { ref: "EN-1", waHref: null, paymentUrl: null, amount: 3200, savedAt: Date.now() };
    const good = { orderId: "order_ABC1", amount: 320000, currency: "INR", keyId: "rzp_live_X1", name: "ELLA NOOR", test: false };
    expect(parseSavedWebsiteOrder({ ...base, razorpay: good, paid: true })).toMatchObject({ razorpay: good, paid: true });
    expect(parseSavedWebsiteOrder({ ...base, razorpay: { ...good, keyId: "secret" } })?.razorpay).toBeNull();
  });
});
