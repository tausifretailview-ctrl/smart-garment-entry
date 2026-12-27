import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { shopErrorKind, summarizeShopErrors, type ShopErrorRow } from "./platformShopErrors";

const row = (over: Partial<ShopErrorRow>): ShopErrorRow => ({
  organization_id: "org-a",
  shop: "A SHOP",
  operation: "bill_save_failed",
  errors: 1,
  users: 1,
  last_at: "2026-12-26T10:00:00Z",
  last_message: "x",
  ...over,
});

describe("shopErrorKind", () => {
  it("groups the app's failure steps", () => {
    expect(shopErrorKind("bill_save_failed")).toBe("bill_save");
    expect(shopErrorKind("purchase_bill_save")).toBe("bill_save");
    expect(shopErrorKind("unhandled:save the bill")).toBe("bill_save");
    expect(shopErrorKind("stock_check_cart")).toBe("stock_check");
    expect(shopErrorKind("auto_backup")).toBe("backup");
    expect(shopErrorKind("statement_timeout_read")).toBe("timeout");
    expect(shopErrorKind("statement_timeout_write")).toBe("timeout");
    expect(shopErrorKind("bill_whatsapp_not_sent")).toBe("whatsapp_bill");
    expect(shopErrorKind("page_load_stalled")).toBe("other");
  });
});

describe("summarizeShopErrors", () => {
  it("adds up serious failures per shop, keeps the latest message, leaves out shops with only minor ones", () => {
    const out = summarizeShopErrors([
      row({ operation: "bill_save_failed", errors: 3, users: 2, last_at: "2026-12-26T09:00:00Z", last_message: "old" }),
      row({ operation: "stock_check_item", errors: 4, users: 1, last_at: "2026-12-26T11:00:00Z", last_message: "Failed to fetch" }),
      row({ operation: "page_load_stalled", errors: 50, last_at: "2026-12-26T12:00:00Z", last_message: "minor" }),
      row({ organization_id: "org-b", shop: "B SHOP", operation: "auto_backup", errors: 1 }),
      row({ organization_id: "org-c", shop: "C SHOP", operation: "bill_whatsapp_not_sent", errors: 9 }),
    ]);
    expect(out.map((s) => s.shop)).toEqual(["A SHOP", "B SHOP"]);
    expect(out[0]).toMatchObject({
      serious: 7,
      byKind: { bill_save: 3, stock_check: 4 },
      users: 2,
      lastMessage: "Failed to fetch",
      lastOperation: "stock_check_item",
      lastAt: "2026-12-26T11:00:00Z",
    });
  });
});
