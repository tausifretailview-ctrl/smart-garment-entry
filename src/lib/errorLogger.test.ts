import { afterEach, describe, expect, it, vi } from "vitest";

const insert = vi.fn().mockResolvedValue({ error: null });
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } } }) },
    from: () => ({ insert }),
  },
}));

import { lastOpenedShopId, logError } from "./errorLogger";

const SHOP = "11111111-2222-3333-4444-555555555555";

afterEach(() => {
  localStorage.clear();
  insert.mockClear();
});

describe("errors logged without a shop", () => {
  it("use the shop this login last opened", async () => {
    localStorage.setItem("currentOrgId_user-1", SHOP);
    expect(lastOpenedShopId("user-1")).toBe(SHOP);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await logError({ operation: "unhandled_rejection" }, new Error("boom"));
    expect(insert.mock.calls[0][0]).toMatchObject({ organization_id: SHOP, operation: "unhandled_rejection" });
  });

  it("keep the shop they were given, and stay empty when nothing sensible is stored", async () => {
    localStorage.setItem("currentOrgId_user-1", "not-a-shop");
    expect(lastOpenedShopId("user-1")).toBeNull();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await logError({ operation: "x", organizationId: "given" }, new Error("boom"));
    expect(insert.mock.calls[0][0].organization_id).toBe("given");
  });
});
