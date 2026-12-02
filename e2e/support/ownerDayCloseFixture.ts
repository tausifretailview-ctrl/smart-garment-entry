import { E2E_ORG_ID, type MockBackend } from "./mockBackend";

/**
 * Shared by owner-day-close-whatsapp(.phone).spec.ts. Patel R Choice (Dec 2026): the owner gets every shop's day close on WhatsApp, laid out like the
 * thermal day-close slip, sent through a shop's Ezzy ERP WhatsApp to the Owner WhatsApp Number of
 * Company Profile.
 */
export const SHOP_B = "33333333-3333-4333-8333-333333333333";
export const SHOP_C = "44444444-4444-4444-8444-444444444444";
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function setupOwnerDayClose(backend: MockBackend, opts: { ezzyWhatsApp: boolean }) {
  const today = ymd(new Date());
  backend.onRpc("get_sibling_shops", () => [
    { id: SHOP_B, name: "PRCL", slug: "patel-r-choice-prcl" },
    { id: SHOP_C, name: "PRCM", slug: "p-rchoice-prcm" },
  ]);
  const stats: Record<string, { total_sales: number; invoice_count: number }> = {
    [E2E_ORG_ID]: { total_sales: 12000, invoice_count: 8 },
    [SHOP_B]: { total_sales: 4500, invoice_count: 3 },
    [SHOP_C]: { total_sales: 2500, invoice_count: 2 },
  };
  backend.onRpc("get_erp_dashboard_stats", (args) => stats[String(args.p_org_id)] ?? {});
  backend.addRows("daily_tally_snapshot", [
    {
      id: "c1", organization_id: E2E_ORG_ID, tally_date: today, expected_cash: 4062, physical_cash: 3970, deposit_to_bank: 1000, leave_in_drawer: 500,
      denomination_data: {
        accountTally: {
          version: 1, closedAt: new Date().toISOString(), closedBy: "sudakar@gmail.com",
          cashSale: 4062, cardSale: 0, upiSale: 7938, totalSale: 12000, shortReason: "change given wrong",
        },
      },
    },
    { id: "c2", organization_id: SHOP_B, tally_date: today, expected_cash: 800, physical_cash: 800, deposit_to_bank: 0, leave_in_drawer: 800, denomination_data: { counts: { 500: 1 } } },
  ]);
  // This shop has no Owner WhatsApp Number; shop B's Company Profile has it.
  backend.addRows("settings", [{ organization_id: SHOP_B, owner_phone: "98200 11122" }]);
  backend.addRows("whatsapp_api_settings", [
    { organization_id: E2E_ORG_ID, send_provider: "wappconnect", is_active: true, builtin_status: null },
    ...(opts.ezzyWhatsApp ? [{ organization_id: SHOP_C, send_provider: "builtin", is_active: true, builtin_status: "connected" }] : []),
  ]);
}

