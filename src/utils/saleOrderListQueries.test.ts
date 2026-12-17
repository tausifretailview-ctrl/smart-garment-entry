import { describe, expect, it } from "vitest";
import {
  applySaleOrderListFilters,
  saleOrderSalesmanName,
  saleOrderSalesmanOptions,
  type SaleOrderListFilters,
} from "./saleOrderListQueries";
import { saleOrderDashboardThisMonthRange } from "./saleOrderDashboardDates";

type Call = { method: string; column?: string; value?: unknown };

function createFilterRecorder() {
  const calls: Call[] = [];
  const query = {
    eq(column: string, value: unknown) {
      calls.push({ method: "eq", column, value });
      return query;
    },
    or(filters: string) {
      calls.push({ method: "or", value: filters });
      return query;
    },
    gte(column: string, value: string) {
      calls.push({ method: "gte", column, value });
      return query;
    },
    lte(column: string, value: string) {
      calls.push({ method: "lte", column, value });
      return query;
    },
  };
  return { query, calls };
}

function baseFilters(overrides: Partial<SaleOrderListFilters> = {}): SaleOrderListFilters {
  return {
    statusFilter: "all",
    customerFilter: "all",
    searchQuery: "",
    ...overrides,
  };
}

describe("applySaleOrderListFilters", () => {
  it("On Hold filters by the acceptance drop-down, not the order status", () => {
    const { query, calls } = createFilterRecorder();
    applySaleOrderListFilters(query, baseFilters({ statusFilter: "hold" }));
    expect(calls).toContainEqual({ method: "eq", column: "acceptance_status", value: "hold" });
    expect(calls.filter((c) => c.column === "status")).toEqual([]);
  });

  it("does not constrain order_date when no dates are set (legacy all-time)", () => {
    const { query, calls } = createFilterRecorder();
    applySaleOrderListFilters(query, baseFilters());
    expect(calls.filter((c) => c.column === "order_date")).toEqual([]);
  });

  it("applies month bounds on order_date for the dashboard default range", () => {
    const { fromDate, toDate } = saleOrderDashboardThisMonthRange(new Date("2026-08-24T12:00:00"));
    const { query, calls } = createFilterRecorder();
    applySaleOrderListFilters(query, baseFilters({ fromDate, toDate }));

    expect(calls).toContainEqual({ method: "gte", column: "order_date", value: "2026-08-01" });
    expect(calls).toContainEqual({
      method: "lte",
      column: "order_date",
      value: "2026-08-31T23:59:59.999Z",
    });
  });
});

describe("salesman column and filter", () => {
  const staff = [
    { id: "e1", employee_name: "Ramesh", user_id: "u1", email: "ramesh@shop.in" },
    { id: "e2", employee_name: "Suresh", user_id: null, email: null },
  ];

  it("names field app orders by the staff linked to the login", () => {
    expect(saleOrderSalesmanName({ created_by: "u1", salesman: "x@y.in" }, staff)).toBe("Ramesh");
    expect(saleOrderSalesmanName({ created_by: "u9", salesman: "ramesh@shop.in" }, staff)).toBe("Ramesh");
    expect(saleOrderSalesmanName({ created_by: "u9", salesman: "amit@shop.in" }, staff)).toBe("amit");
  });

  it("keeps the salesman picked on a desktop order", () => {
    expect(saleOrderSalesmanName({ created_by: "u1", salesman: "Suresh" }, staff)).toBe("Suresh");
    expect(saleOrderSalesmanName({ created_by: "u1", salesman: null }, staff)).toBe("");
  });

  it("filters by staff name, login email and field app login", () => {
    const options = saleOrderSalesmanOptions(staff);
    const { query, calls } = createFilterRecorder();
    applySaleOrderListFilters(query, baseFilters({ salesmanFilter: "e1", salesmanOptions: options }));
    expect(calls).toEqual([
      {
        method: "or",
        value:
          'salesman.eq."Ramesh",salesman.eq."ramesh@shop.in",and(created_by.eq.u1,salesman.ilike."%@%")',
      },
    ]);
  });
});
