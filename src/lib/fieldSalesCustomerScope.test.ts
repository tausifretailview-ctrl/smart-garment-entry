import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/contexts/OrganizationContext", () => ({ useOrganization: () => ({ currentOrganization: null }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
import {
  customerInScope,
  filterCustomersByScope,
  parseFieldSalesCustomerScope,
  readFieldSalesOwnCustomersOnly,
} from "./fieldSalesCustomerScope";

describe("Field Sales own-customers rule (SQL 168)", () => {
  it("reads the shop setting (off by default)", () => {
    expect(readFieldSalesOwnCustomersOnly(undefined)).toBe(false);
    expect(readFieldSalesOwnCustomersOnly({})).toBe(false);
    expect(readFieldSalesOwnCustomersOnly({ field_sales_own_customers_only: true })).toBe(true);
  });

  it("not restricted: every customer", () => {
    const scope = parseFieldSalesCustomerScope({ restricted: false });
    expect(customerInScope(scope, "c9")).toBe(true);
    expect(filterCustomersByScope([{ id: "c1" }, { id: "c9" }], scope)).toHaveLength(2);
  });

  it("restricted: only his customers", () => {
    const scope = parseFieldSalesCustomerScope({ restricted: true, customer_ids: ["c1", "c2"] });
    expect(customerInScope(scope, "c1")).toBe(true);
    expect(customerInScope(scope, "c9")).toBe(false);
    expect(customerInScope(scope, undefined)).toBe(false);
    expect(filterCustomersByScope([{ id: "c1" }, { id: "c9" }, { id: "c2" }], scope).map((c) => c.id)).toEqual(["c1", "c2"]);
  });

  it("restricted with no customers yet shows none", () => {
    const scope = parseFieldSalesCustomerScope({ restricted: true, customer_ids: [] });
    expect(filterCustomersByScope([{ id: "c1" }], scope)).toEqual([]);
  });

  it("an unexpected answer shows everyone (as before the SQL)", () => {
    expect(parseFieldSalesCustomerScope(null).restricted).toBe(false);
    expect(parseFieldSalesCustomerScope("x").restricted).toBe(false);
  });

  it("the server function: assigned customers + his orders, admins / managers / all-customers tick see all", () => {
    const sql = readFileSync("supabase/migrations/20270821120000_field_sales_own_customers.sql", "utf8");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS salesman_employee_id uuid");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS field_sales_all_customers boolean NOT NULL DEFAULT false");
    expect(sql).toContain("sale_settings->>'field_sales_own_customers_only' = 'true'");
    expect(sql).toContain("v_role IN ('admin', 'manager', 'platform_admin')");
    expect(sql).toContain("c.salesman_employee_id = v_emp.id");
    expect(sql).toContain("o.created_by = v_uid");
    expect(sql).toContain("p_org_id IN (SELECT public.get_user_organization_ids(v_uid))");
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.get_field_sales_customer_scope\(uuid\) FROM PUBLIC, anon;/);
  });
});
