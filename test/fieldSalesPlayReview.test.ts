import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";

vi.mock("@capacitor/app", () => ({ App: { addListener: vi.fn(async () => ({ remove: vi.fn() })) } }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@capacitor/splash-screen", () => ({ SplashScreen: { hide: vi.fn() } }));
vi.mock("@capacitor/status-bar", () => ({ StatusBar: {}, Style: { Dark: "DARK", Light: "LIGHT" } }));
vi.mock("@capacitor/keyboard", () => ({ Keyboard: {}, KeyboardResize: { Body: "body" } }));

import {
  FIELD_SALES_QUERY_HEADS,
  isFieldSalesQuery,
  refreshFieldSalesScreens,
} from "@/hooks/useFieldSalesLiveRefresh";
import { LIVE_MONEY_QUERY_HEADS } from "@/utils/moneyViewFreshnessInvalidation";
import { LIVE_STOCK_QUERY_HEADS } from "@/lib/liveStockRefresh";
import { isFieldSalesNativeApp } from "@/hooks/useNativeApp";
import { isRetryableUploadError, prepareProductPhoto, PHOTO_FORMAT_UNREADABLE } from "@/lib/data/productColorImages";

describe("Field Sales live refresh", () => {
  it("knows the Field Sales screens' queries", () => {
    expect(isFieldSalesQuery({ queryKey: ["fs-my-orders", "org", "u", "pending", ""] })).toBe(true);
    expect(isFieldSalesQuery({ queryKey: ["salesman-outstanding", "org"] })).toBe(true);
    expect(isFieldSalesQuery({ queryKey: ["pos-products", "org"] })).toBe(false);
  });

  it("payments and bills saved at the shop reload the Field Sales money screens", () => {
    const money = new Set<string>(LIVE_MONEY_QUERY_HEADS as readonly string[]);
    for (const head of ["fs-dashboard-orders", "fs-my-orders", "fs-customer-ledger", "salesman-customer-list", "salesman-outstanding"]) {
      expect(money.has(head), head).toBe(true);
    }
    expect((LIVE_STOCK_QUERY_HEADS as readonly string[]).includes("catalogue-products")).toBe(true);
    expect(FIELD_SALES_QUERY_HEADS.length).toBeGreaterThan(5);
  });

  it("reloads only the Field Sales screens on show", async () => {
    const qc = new QueryClient();
    const fs = vi.fn(async () => 1);
    const other = vi.fn(async () => 2);
    const unsubA = qc.getQueryCache().build(qc, { queryKey: ["fs-my-orders", "o"], queryFn: fs });
    const unsubB = qc.getQueryCache().build(qc, { queryKey: ["pos-products", "o"], queryFn: other });
    qc.setQueryData(["fs-my-orders", "o"], 0);
    qc.setQueryData(["pos-products", "o"], 0);
    await refreshFieldSalesScreens(qc);
    expect(qc.getQueryState(["fs-my-orders", "o"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["pos-products", "o"])?.isInvalidated).toBe(false);
    void unsubA;
    void unsubB;
  });
});

describe("Phone photo upload", () => {
  it("refuses a file that is not a photo", async () => {
    const file = new File(["x"], "notes.pdf", { type: "application/pdf" });
    await expect(prepareProductPhoto(file)).rejects.toThrow(PHOTO_FORMAT_UNREADABLE);
  });

  it("retries a dropped upload, not a refusal by the server", () => {
    expect(isRetryableUploadError("Failed to fetch")).toBe(true);
    expect(isRetryableUploadError("network request timed out")).toBe(true);
    expect(isRetryableUploadError("new row violates row-level security policy")).toBe(false);
    expect(isRetryableUploadError("The resource already exists")).toBe(false);
    expect(isRetryableUploadError("Payload too large")).toBe(false);
  });
});

describe("Status bar colour per app", () => {
  it("knows the Field Sales app by its app id or start link", () => {
    expect(isFieldSalesNativeApp("in.inventoryshop.app.fieldsales", "")).toBe(true);
    expect(isFieldSalesNativeApp("in.inventoryshop.app", "?app=fieldsales")).toBe(true);
    expect(isFieldSalesNativeApp("in.inventoryshop.app", "")).toBe(false);
  });
});
