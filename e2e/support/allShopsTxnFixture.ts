import { E2E_ORG_ID, E2E_USER_ID } from "./mockBackend";
import type { MockBackend } from "./mockBackend";

/** Three shops of one owner with a day of bills, a purchase, a receipt and a transfer (All Shops → Transactions). */
const SHOP_B = "33333333-3333-4333-8333-333333333333";
const SHOP_C = "44444444-4444-4444-8444-444444444444";
const NOT_MINE = "55555555-5555-4555-8555-555555555555";
const at = (h: number) => {
  const d = new Date();
  d.setHours(h, 0, 0, 0);
  return d.toISOString();
};
const today = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
})();
const sale = (id: string, org: string, no: string, name: string, amount: number, h: number, extra: Record<string, unknown> = {}) => ({
  id, organization_id: org, sale_number: no, sale_type: "pos", sale_date: at(h), created_at: at(h), customer_name: name,
  customer_phone: "9876543210", net_amount: amount, paid_amount: amount, payment_method: "cash", payment_status: "completed",
  is_cancelled: false, is_dc_bill: false, deleted_at: null, ...extra,
});

export function setupAllShopsTxns(backend: MockBackend) {
  backend.onRpc("get_sibling_shops", () => [
    { id: SHOP_B, name: "PRCL", slug: "patel-r-choice-prcl" },
    { id: SHOP_C, name: "PRCM", slug: "p-rchoice-prcm" },
  ]);
  backend.onRpc("get_erp_dashboard_stats", (args) =>
    ({
      [E2E_ORG_ID]: { total_sales: 2124, invoice_count: 1, cash_collection: 2124 },
      [SHOP_B]: { total_sales: 5867, invoice_count: 1, cash_collection: 0 },
      [SHOP_C]: { total_sales: 0, invoice_count: 0, cash_collection: 0 },
    })[String(args.p_org_id)] ?? {},
  );
  backend
    .addRows("sales", [
      sale("s1", E2E_ORG_ID, "POS/26-27/7", "RAVI KUMAR", 2124, 10),
      sale("s2", SHOP_B, "POS/26-27/41", "SITA PATEL", 5867, 12, { payment_method: "upi" }),
      // A shop this login is not admin of never shows.
      sale("s3", NOT_MINE, "POS/X/1", "SOMEONE ELSE", 999, 13),
    ])
    .addRows("sale_items", [
      { id: "l1", sale_id: "s2", product_name: "SPYKAR T SHIRT", size: "L", color: "BLACK", quantity: 3, unit_price: 2299, line_total: 5867, deleted_at: null },
    ])
    .addRows("purchase_bills", [
      {
        id: "p1", organization_id: SHOP_C, software_bill_no: "PUR/26-27/9", supplier_invoice_no: "SL-88", bill_date: today, created_at: at(11),
        supplier_name: "SPYKAR LIFESTYLE", net_amount: 45000, payment_status: "pending", is_cancelled: false, is_dc_purchase: false, deleted_at: null,
      },
    ])
    .addRows("sale_returns", [])
    .addRows("voucher_entries", [
      {
        id: "v1", organization_id: SHOP_B, voucher_number: "RCP/3", voucher_type: "receipt", voucher_date: today, created_at: at(9),
        total_amount: 1500, payment_method: "cash", reference_type: "customer", reference_id: "c9", deleted_at: null,
      },
    ])
    .addRows("customers", [{ id: "c9", organization_id: SHOP_B, customer_name: "MEENA SHAH", deleted_at: null }])
    .addRows("stock_transfers", [
      {
        id: "t1", from_organization_id: E2E_ORG_ID, to_organization_id: SHOP_C, transfer_number: "ST/5", transfer_date: at(8), created_at: at(8),
        total_qty: 12, total_value: 6000, status: "pending", notes: null,
      },
    ]);
}

/**
 * Shop short names (Dec 2026): the owner is admin of the two other shops too (their settings
 * are read like this shop's); one of them already has a short name.
 */
export function ownerOfThreeShopsWithShortNames(backend: MockBackend) {
  setupAllShopsTxns(backend);
  backend.onRpc("get_sibling_shops", () => [
    { id: SHOP_B, name: "PATEL RCHOICE PRCL", slug: "patel-r-choice-prcl" },
    { id: SHOP_C, name: "PATEL RCHOICE PRCAMEN", slug: "p-rchoice-prcm" },
  ]);
  const base = backend.tables.organizations[0];
  const shopB = { ...base, id: SHOP_B, name: "PATEL RCHOICE PRCL", slug: "patel-r-choice-prcl", organization_number: 2, settings: {} };
  const shopC = { ...base, id: SHOP_C, name: "PATEL RCHOICE PRCAMEN", slug: "p-rchoice-prcm", organization_number: 3, settings: { short_name: "PRCM" } };
  backend.addRows("organizations", [shopB, shopC]).addRows("organization_members", [
    { id: "m2", organization_id: SHOP_B, user_id: E2E_USER_ID, role: "admin", organizations: shopB },
    { id: "m3", organization_id: SHOP_C, user_id: E2E_USER_ID, role: "admin", organizations: shopC },
  ]);
}
