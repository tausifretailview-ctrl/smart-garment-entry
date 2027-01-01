import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  EMPTY_ADDRESS_GROUP,
  customerAddressGroupPatch,
  customerGroupsFromMap,
  isMissingAddressGroupColumn,
  normalizeCustomerGroup,
  readCustomerAddressGroup,
  stateFromGstin,
} from "./customerAddressGroup";

describe("customer address parts and group (SQL 245)", () => {
  it("keeps groups upper case with single spaces", () => {
    expect(normalizeCustomerGroup("  andheri   west ")).toBe("ANDHERI WEST");
    expect(normalizeCustomerGroup(null)).toBe("");
  });

  it("sends nothing when no box was filled, so saving works before the SQL", () => {
    expect(customerAddressGroupPatch(EMPTY_ADDRESS_GROUP)).toEqual({});
    expect(customerAddressGroupPatch({ ...EMPTY_ADDRESS_GROUP, state: "  " })).toEqual({});
  });

  it("sends only changed boxes, cleared boxes as null", () => {
    const prev = readCustomerAddressGroup({ state: "Gujarat", pincode: "395003", customer_group: "surat" });
    expect(prev.customer_group).toBe("SURAT");
    const patch = customerAddressGroupPatch({ ...prev, pincode: "", customer_group: "Retail" }, prev);
    expect(patch).toEqual({ pincode: null, customer_group: "RETAIL" });
  });

  it("reads the state from a GST number", () => {
    expect(stateFromGstin("27AAAPL1234C1ZV")).toBe("Maharashtra");
    expect(stateFromGstin("")).toBe("");
  });

  it("lists groups A to Z with counts", () => {
    const map = new Map([
      ["a", "VAPI"],
      ["b", "ANDHERI"],
      ["c", "VAPI"],
    ]);
    expect(customerGroupsFromMap(map)).toEqual([
      { name: "ANDHERI", count: 1 },
      { name: "VAPI", count: 2 },
    ]);
  });

  it("knows the missing-column error", () => {
    expect(isMissingAddressGroupColumn({ code: "42703", message: 'column customers.customer_group does not exist' })).toBe(true);
    expect(isMissingAddressGroupColumn({ code: "23505", message: "duplicate key" })).toBe(false);
  });
});
