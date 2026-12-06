/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/OrganizationContext", () => ({ useOrganization: () => ({ currentOrganization: { id: "org-1" } }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-1" } }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}) } }));

import { LOCAL_BACKUP_DRAFT_TYPES, pickNewerDraftCopy } from "./useDraftSave";

/** B21: a Field Sales order draft also lives on the phone, so no network does not lose it. */
describe("Field Sales draft kept on the device", () => {
  it("keeps a device copy of Field Sales and Sale Bill drafts", () => {
    expect(LOCAL_BACKUP_DRAFT_TYPES.has("salesman_sale_order")).toBe(true);
    expect(LOCAL_BACKUP_DRAFT_TYPES.has("sale_invoice")).toBe(true);
    // Purchase keeps its own browser copy elsewhere.
    expect(LOCAL_BACKUP_DRAFT_TYPES.has("purchase")).toBe(false);
  });

  it("reopens the device copy only when it is newer than the database row", () => {
    const local = { savedAt: Date.parse("2026-12-06T10:05:00Z"), data: {} };
    expect(pickNewerDraftCopy("2026-12-06T10:00:00Z", local)).toBe("local"); // last save never landed
    expect(pickNewerDraftCopy("2026-12-06T10:05:00Z", local)).toBe("db");
    expect(pickNewerDraftCopy("2026-12-06T10:06:00Z", local)).toBe("db");
    expect(pickNewerDraftCopy("2026-12-06T10:00:00Z", null)).toBe("db");
    expect(pickNewerDraftCopy(null, local)).toBe("local");
  });

  it("falls back to the device copy when the database cannot be read (offline)", () => {
    const src = readFileSync("src/hooks/useDraftSave.tsx", "utf8");
    const catchAt = src.indexOf("console.error('Error checking draft:', error);");
    expect(catchAt).toBeGreaterThan(0);
    expect(src.slice(catchAt, catchAt + 400)).toContain("readLocalBackup(currentOrganization.id, user.id, draftType)");
  });
});

/** B20: the offline page's Retry reopens the app that failed, not always the owner app. */
describe("native-load-error.html Retry", () => {
  const html = readFileSync("public/native-load-error.html", "utf8");
  it("sends Field Sales back to its own start address", () => {
    expect(html).toContain('"https://app.inventoryshop.in/?app=fieldsales"');
    expect(html).toContain("app.getInfo()");
    expect(html).toMatch(/\\\.fieldsales\$/);
    expect(html).not.toContain(`onclick="location.href='https://app.inventoryshop.in/'"`);
  });

  it("picks the address from the app id", () => {
    const fn = html.match(/function startUrlForAppId\(id\) \{([\s\S]*?)\n\s*\}/);
    expect(fn).toBeTruthy();
    const startUrlForAppId = new Function(
      "id",
      `var OWNER_URL = "owner"; var FIELD_SALES_URL = "field"; ${fn![1]}`,
    ) as (id: unknown) => string;
    expect(startUrlForAppId("com.ezzyerp.app.fieldsales")).toBe("field");
    expect(startUrlForAppId("com.ezzyerp.app")).toBe("owner");
    expect(startUrlForAppId(undefined)).toBe("owner");
  });
});
