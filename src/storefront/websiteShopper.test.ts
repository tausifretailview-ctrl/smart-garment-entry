import { describe, expect, it } from "vitest";
import {
  isShopperKey,
  newShopperKey,
  parseOrderMessage,
  shopperAccountFromRpc,
  shopperOrderStatusLabel,
} from "./websiteShopper";

describe("website shopper", () => {
  it("makes a 64-hex browser key", () => {
    const key = newShopperKey();
    expect(isShopperKey(key)).toBe(true);
    expect(newShopperKey()).not.toBe(key);
  });

  it("reads total and payment from the order text", () => {
    const parsed = parseOrderMessage(
      "STORE ORDER · EN-12 M x1 @₹2,499; EN-14 L x2 · Total ₹7,497 · Pay 30% advance (UPI) · Paid now ₹2,249 · Due later ₹5,248 · UTR 123456789012 · Ship: 1 Road, Pune · PIN 411001 [v:6f1c2a3b-1111-2222-3333-444455556666]",
    );
    expect(parsed.itemsText).toBe("EN-12 M x1 @₹2,499; EN-14 L x2");
    expect(parsed.total).toBe(7497);
    expect(parsed.payment).toBe("30% advance (UPI)");
    expect(parsed.paidNow).toBe(2249);
    expect(parsed.dueLater).toBe(5248);
  });

  it("hides the shop's unchecked-payment note", () => {
    const parsed = parseOrderMessage("STORE ORDER · EN-1 x1 · Total ₹999 · Pay ₹999 by UPI in PhonePe (not checked - see bank)");
    expect(parsed.payment).toBe("₹999 by UPI in PhonePe");
  });

  it("labels order status for the shopper", () => {
    expect(shopperOrderStatusLabel("new", false)).toBe("Order placed");
    expect(shopperOrderStatusLabel("contacted", false)).toBe("Payment confirmed");
    expect(shopperOrderStatusLabel("new", true)).toBe("Confirmed · bill made");
    expect(shopperOrderStatusLabel("closed", false)).toBe("Cancelled");
  });

  it("reads the RPC reply", () => {
    const account = shopperAccountFromRpc({
      ok: true,
      shopper: { name: "Asha", phone: "9876543210", address: "1 Road", pincode: "411001" },
      orders: [
        {
          id: "o1",
          created_at: "2026-12-19T10:00:00Z",
          status: "converted",
          message: "STORE ORDER · EN-12 M x1 · Total ₹999 · Pay UPI — paid in full",
          items: [{ name: "Kurta", size: "M", colour: null, qty: 1 }],
          bill: { number: "INV/1", date: "2026-12-19", amount: 999, paid: 500, status: "partial" },
        },
      ],
      app_subdomain: "ellanoor",
    });
    expect(account?.name).toBe("Asha");
    expect(account?.orders[0].total).toBe(999);
    expect(account?.orders[0].bill?.paid).toBe(500);
    expect(account?.appSubdomain).toBe("ellanoor");
    expect(shopperAccountFromRpc({ ok: false, error: "unknown_shopper" })).toBeNull();
  });
});
