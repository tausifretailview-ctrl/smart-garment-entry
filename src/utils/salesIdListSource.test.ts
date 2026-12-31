import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetSalesIdListProbe,
  salesByIdList,
  salesIdListAvailable,
  salesIdListKnownMissing,
} from "./salesIdListSource";

const ORG = "11111111-1111-1111-1111-111111111111";

describe("salesIdListAvailable", () => {
  beforeEach(() => resetSalesIdListProbe());

  it("asks once with an empty list and remembers a yes", async () => {
    const rpc = vi.fn(async () => ({ data: [], error: null }));
    const client = { rpc } as never;
    expect(await salesIdListAvailable(client, ORG)).toBe(true);
    expect(await salesIdListAvailable(client, ORG)).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("sales_in_id_list", { p_organization_id: ORG, p_ids: [] });
  });

  it("a missing function is remembered; another failure asks again next time", async () => {
    const missing = { rpc: vi.fn(async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } })) };
    expect(await salesIdListAvailable(missing as never, ORG)).toBe(false);
    expect(salesIdListKnownMissing()).toBe(true);

    resetSalesIdListProbe();
    const notAList = { rpc: vi.fn(async () => ({ data: null, error: null })) };
    expect(await salesIdListAvailable(notAList as never, ORG)).toBe(false);

    resetSalesIdListProbe();
    const flaky = { rpc: vi.fn(async () => ({ data: null, error: { code: "57014", message: "timeout" } })) };
    expect(await salesIdListAvailable(flaky as never, ORG)).toBe(false);
    expect(salesIdListKnownMissing()).toBe(false);
    await salesIdListAvailable(flaky as never, ORG);
    expect(flaky.rpc).toHaveBeenCalledTimes(2);
  });
});

describe("salesByIdList", () => {
  it("sends the ids in the body and selects like the table read; count is exact", () => {
    const select = vi.fn(() => "builder");
    const rpc = vi.fn(() => ({ select }));
    const client = { rpc } as never;
    expect(salesByIdList(client, ORG, ["a", "b"], "id, sale_number")).toBe("builder");
    expect(rpc).toHaveBeenLastCalledWith("sales_in_id_list", { p_organization_id: ORG, p_ids: ["a", "b"] });
    salesByIdList(client, ORG, ["a"], "id", { count: true });
    expect(rpc).toHaveBeenLastCalledWith("sales_in_id_list", { p_organization_id: ORG, p_ids: ["a"] }, { count: "exact" });
    expect(select).toHaveBeenLastCalledWith("id");
  });
});
