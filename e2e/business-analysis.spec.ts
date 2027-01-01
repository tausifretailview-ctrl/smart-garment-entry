import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/** Business Insights → Overview and Customers (Dec 2026, SQL 212). */
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return ymd(d);
};
const sum = (l: { sales: number }[]) => l.reduce((s, x) => s + x.sales, 0);

function series(from: string, to: string, scale: number) {
  const out: { day: string; sales: number }[] = [];
  const d = new Date(`${from}T12:00:00`);
  for (let i = 0; ymd(d) <= to; i += 1, d.setDate(d.getDate() + 1)) {
    const weekend = [0, 5, 6].includes(d.getDay());
    out.push({ day: ymd(d), sales: Math.round(scale * (weekend ? 118000 : 66000) * (1 + (i % 5) * 0.05)) });
  }
  return out;
}

const overview = (a: Record<string, unknown>) => {
  const daily = series(String(a.p_from), String(a.p_to), 1);
  const before = series(String(a.p_compare_from), String(a.p_compare_to), 0.87);
  const sales = sum(daily);
  return {
    can_view_profit: true,
    current: { sales, bills: 2184, pos_sales: sales * 0.6, other_sales: sales * 0.4, cash: sales * 0.31, upi: sales * 0.46, card: sales * 0.09, finance: 0 },
    compare: { sales: sum(before), bills: 2058 },
    daily,
    compare_daily: before,
    categories: [
      ["Kurti", 512000, 34], ["Saree", 418000, 28], ["Lehenga", 301000, 37],
      ["Dupatta", 162000, 41], ["Gown", 149000, 22], ["Leggings", 98000, 12],
    ].map(([name, s, margin_pct]) => ({ name, sales: s, margin_pct })),
    unpaid: { d30: 231000, d60: 122000, d90: 75000, d90plus: 210000, bills_90plus: 23 },
    attention: { at_risk: 426, sold_out: 18, dead_sizes: 312, dead_value: 342000, no_rate: 37 },
  };
};

const CUSTOMER = "aaaaaaaa-0000-4000-8000-000000000001";
const customers = {
  current: { customers: 3412, new_customers: 1046, named_sales: 10570000, walkin_sales: 2980000 },
  compare: { customers: 3025, new_customers: 884, named_sales: 9300000, walkin_sales: 2900000 },
  months: [728, 781, 636, 1148, 1004, 917].map((c, i) => ({ month: `2026-${pad(i + 7)}-01`, customers: c, new_customers: Math.round(c * 0.14) })),
  groups: [
    ["champion", 214, 4020000], ["loyal", 682, 2850000], ["new", 318, 630000],
    ["at_risk", 426, 1460000], ["lost", 762, 1120000], ["occasional", 1010, 900000],
  ].map(([grp, n, s]) => ({ grp, customers: n, sales_12m: s, sales_all: s })),
  top: Array.from({ length: 12 }, (_, i) => ({
    customer_id: i === 0 ? CUSTOMER : `aaaaaaaa-0000-4000-8000-0000000001${pad(i)}`,
    name: ["Shree Fashion", "Anand Garments", "Neha Boutique", "Kavita Mehta", "Sana Collection", "Pooja Jadhav", "Ritu Agarwal", "Lakshmi Textiles", "Anjali Pawar", "Royal Ethnic", "Eleventh Buyer", "Twelfth Buyer"][i],
    area: ["Pune", "Satara", "Kolhapur", null][i % 4],
    bills: 46 - i * 3,
    sales: Math.round(482000 / (1 + i * 0.35)),
    last_day: i === 4 ? daysAgo(75) : daysAgo(i),
  })),
  areas: [
    ...[["Pune", 4210000], ["Pimpri", 1980000], ["Satara", 1240000], ["Kolhapur", 960000], ["PIN 413001", 710000]].map(([area, s]) => ({ area, kind: "area", sales: s, customers: 100 })),
    { area: null, kind: "unknown", sales: 1470000, customers: 900 },
  ],
};

test.beforeEach(async ({ backend }) => {
  backend.onRpc("get_business_overview", overview);
  backend.onRpc("get_customer_analysis", () => customers);
  backend.onRpc("get_net_profit_kpis", (a) => {
    const now = String(a.p_from_date).startsWith(String(new Date().getFullYear()));
    return { sr_adjusted: true, net_sales_after_sr: 1, gross_profit_after_sr: now ? 571000 : 520000, margin_after_sr: now ? 31 : 32.2 };
  });
  backend.onRpc("get_customer_group_members", (a) =>
    a.p_group === "at_risk"
      ? [
          { customer_id: CUSTOMER, customer_name: "Sunita Patil", phone: "9876543210", area: "Pune", bills_12m: 4, sales_12m: 8200, sales_all: 21400, last_day: daysAgo(80) },
          { customer_id: "aaaaaaaa-0000-4000-8000-000000000002", customer_name: "No Mobile", phone: null, area: null, bills_12m: 3, sales_12m: 900, sales_all: 900, last_day: daysAgo(90) },
        ]
      : [],
  );
  backend.addRows("customers", [
    { id: CUSTOMER, organization_id: E2E_ORG_ID, customer_name: "Priya Shah", phone: "9876543210", birthday: `1990-${daysAgo(0).slice(5)}`, anniversary: null, deleted_at: null },
  ]);
});

test("Overview: cards, period buttons, last-year switch and a click through to the at-risk names", async ({ page, backend }) => {
  await page.setViewportSize({ width: 1600, height: 1045 });
  await page.addInitScript(() => localStorage.setItem("sidebar_locked", "false"));
  await page.goto(`/${E2E_ORG_SLUG}/insights`);
  const screen = page.getByTestId("business-overview");
  await expect(screen.getByText("Needs attention")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("overview-profit")).toContainText("₹5.71 L");
  await expect(page.getByTestId("overview-profit")).toContainText("9.8%");
  // On the 1st "This month" and "Today" are the same dates, and Today wins (matchPreset).
  const openPeriod = new Date().getDate() === 1 ? "Today" : "This month";
  await expect(page.getByRole("button", { name: openPeriod, exact: true })).toHaveAttribute("aria-pressed", "true");

  const last = () => backend.rpcCalls("get_business_overview").at(-1)!;
  expect(last()).toMatchObject({ p_org_id: E2E_ORG_ID, p_to: daysAgo(0) });
  const year = new Date().getFullYear();
  expect(String(last().p_compare_from)).toBe(`${year - 1}${String(last().p_from).slice(4)}`);
  if (process.env.SHOT_DIR) {
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${process.env.SHOT_DIR}/overview.png` });
  }

  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect.poll(() => last().p_from).toBe(daysAgo(0));
  await page.getByLabel("Compare with last year").click();
  await expect.poll(() => last().p_compare_from).toBe(daysAgo(1));

  await screen.getByRole("button", { name: /426 regular customers/ }).click();
  const names = page.getByRole("dialog");
  await expect(names).toContainText("At risk customers (2)");
  await expect(names).toContainText("Sunita Patil");
  await expect(names).toContainText("1 have a valid mobile number");
});

test("Customers: groups, top customers and the group's numbers handed to Bulk WhatsApp", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { bulk_whatsapp_enabled: true };
  await page.setViewportSize({ width: 1600, height: 1045 });
  await page.addInitScript(() => localStorage.setItem("sidebar_locked", "false"));
  await page.goto(`/${E2E_ORG_SLUG}/insights`);
  await page.getByRole("tab", { name: "Customers", exact: true }).click({ timeout: 60_000 });
  await expect(page.getByTestId("customers-billed")).toContainText("3,412");
  await expect(page.getByTestId("customer-analysis").getByText("Priya Shah")).toBeVisible();
  const rows = page.getByTestId("top-customers").locator("tbody tr");
  await expect(rows).toHaveCount(10);
  if (process.env.SHOT_DIR) {
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${process.env.SHOT_DIR}/customers.png` });
  }
  await page.getByRole("button", { name: /See all 12/ }).click();
  await expect(rows).toHaveCount(12);

  await page.getByTestId("customer-group-at_risk").click();
  await expect(page.getByRole("dialog")).toContainText("Sunita Patil");
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/group.png`, animations: "disabled" });
  await page.getByRole("button", { name: "Open in Bulk WhatsApp" }).click();
  await expect(page).toHaveURL(/bulk-whatsapp/);
  await expect(page.getByText(/98765 43210/).first()).toBeVisible({ timeout: 30_000 });
});

test("before SQL 212 is run the screen says so, and the older tabs still open", async ({ page, backend }) => {
  delete backend.rpcHandlers.get_business_overview;
  await page.route("**/rpc/get_business_overview*", (route) =>
    route.fulfill({ status: 404, json: { code: "PGRST202", message: "Could not find the function public.get_business_overview" } }),
  );
  await page.goto(`/${E2E_ORG_SLUG}/insights`);
  await expect(page.getByText("One database step is left")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("tab", { name: "Supplier Analysis" }).click();
  await expect(page.getByText("One database step is left")).toBeHidden();
});
