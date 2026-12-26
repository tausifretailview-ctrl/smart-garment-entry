import { describe, expect, it } from "vitest";
import { createFakeLedgerClient } from "../helpers/fakeLedgerSupabase";
import { fetchCustomerLedgerTransactionsWithClient } from "@/utils/customerLedgerTransactions";
import { everyRow } from "@/lib/data/everyRow";

/**
 * The server answers at most 1,000 rows per request. A customer with more bills than that lost the
 * rest from the ledger, and the balance with them.
 */
const ORG = "org-1";
const CUSTOMER = "cust-1";
const BILLS = 2300;

const pad = (n: number) => String(n).padStart(5, "0");
const day = (n: number) => new Date(Date.UTC(2024, 0, 1 + (n % 700))).toISOString().slice(0, 10);

function manyBillsDb() {
  return {
    sales: Array.from({ length: BILLS }, (_, i) => ({
      id: `sale-${pad(i)}`,
      organization_id: ORG,
      customer_id: CUSTOMER,
      sale_number: `INV/${i}`,
      sale_date: `${day(i)}T06:00:00.000Z`,
      created_at: `${day(i)}T06:00:00.000Z`,
      net_amount: 100,
      paid_amount: 0,
      cash_amount: 0,
      card_amount: 0,
      upi_amount: 0,
      sale_return_adjust: 0,
      payment_status: "pending",
      payment_method: "pay_later",
      deleted_at: null,
      is_cancelled: false,
    })),
    // One receipt of 40 against each of the first 1,500 bills.
    voucher_entries: Array.from({ length: 1500 }, (_, i) => ({
      id: `rcpt-${pad(i)}`,
      organization_id: ORG,
      voucher_type: "receipt",
      reference_type: "sale",
      reference_id: `sale-${pad(i)}`,
      voucher_number: `RCP/${i}`,
      voucher_date: day(i),
      created_at: `${day(i)}T07:00:00.000Z`,
      total_amount: 40,
      discount_amount: 0,
      payment_method: "cash",
      description: `Payment for INV/${i}`,
      deleted_at: null,
    })),
  };
}

describe("ledger of one customer with more than 1,000 bills", () => {
  it("lists every bill and receipt, and closes on the true balance", async () => {
    const rows = await fetchCustomerLedgerTransactionsWithClient(
      createFakeLedgerClient(manyBillsDb()) as never,
      ORG,
      CUSTOMER,
      { startDate: null, endDate: null } as never,
      0,
    );
    expect(rows.filter((r) => r.type === "invoice")).toHaveLength(BILLS);
    expect(rows[rows.length - 1].balance).toBe(BILLS * 100 - 1500 * 40);
  });

  it("everyRow gives no rows, not a part of them, when a later page fails", async () => {
    let page = 0;
    const query = {
      order: () => query,
      range: async () =>
        page++ === 0
          ? { data: Array.from({ length: 1000 }, (_, i) => ({ id: i })), error: null }
          : { data: null, error: new Error("network") },
    };
    const { data, error } = await everyRow(query as never);
    expect(data).toBeNull();
    expect((error as Error).message).toBe("network");
  });
});
