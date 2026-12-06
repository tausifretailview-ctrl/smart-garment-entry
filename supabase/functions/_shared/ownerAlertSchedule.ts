// Owner alert timing and message text. Pure (no Deno / Supabase APIs) so the
// edge function and Vitest share it. All shop times are India Standard Time.

export type InvoiceMode = "off" | "all" | "above";

export interface OwnerAlertSettings {
  enabled: boolean;
  cashier_enabled: boolean;
  /** 2 or 3 */
  cashier_every_hours: number;
  /** "HH:MM" IST */
  shop_open: string;
  shop_close: string;
  low_stock_enabled: boolean;
  /** "HH:MM" IST, e.g. ["10:00", "17:00"] */
  low_stock_times: string[];
  low_stock_threshold: number;
  invoice_mode: InvoiceMode;
  invoice_min_amount: number;
  day_end_enabled: boolean;
  /** "HH:MM" IST */
  day_end_time: string;
  /** Add sales per salesman to cashier and day-end alerts (column may be missing before its SQL runs). */
  salesman_summary_enabled?: boolean | null;
}

export interface CashierTotals {
  totalBills: number;
  totalAmount: number;
  totalCash: number;
  totalUpi: number;
  totalCard: number;
  totalBalance: number;
  refundAmount: number;
  totalSaleReturnAdjust: number;
}

const IST_OFFSET_MIN = 330;

/** IST calendar date ("YYYY-MM-DD") and minutes since IST midnight for an instant. */
export function istClock(now: Date): { date: string; minutes: number } {
  const ist = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const date = ist.toISOString().slice(0, 10);
  return { date, minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes() };
}

/** UTC instant of IST midnight that starts `date` ("YYYY-MM-DD"). */
export function istDayStartUtc(date: string): Date {
  return new Date(Date.parse(`${date}T00:00:00Z`) - IST_OFFSET_MIN * 60_000);
}

/** "HH:MM" → minutes; null when malformed. */
export function parseHm(value: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** "14:00" → "2 PM", "09:30" → "9:30 AM". */
export function formatHm(minutes: number): string {
  const h24 = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  const suffix = h24 < 12 ? "AM" : "PM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/**
 * Cashier report slot due now, as a stable key (e.g. "2026-10-02@14:00"), or null.
 * Slots fall every N hours after shop_open, strictly after opening and before closing.
 * The cron runs every 15 minutes, so a slot stays due for one 15-minute window.
 * The send log (unique per slot key) stops a repeat if the cron fires twice.
 */
export function dueCashierSlot(s: OwnerAlertSettings, now: Date, windowMin = 15): string | null {
  if (!s.enabled || !s.cashier_enabled) return null;
  const every = s.cashier_every_hours === 3 ? 3 : 2;
  const open = parseHm(s.shop_open);
  const close = parseHm(s.shop_close);
  if (open == null || close == null || close <= open) return null;
  const { date, minutes } = istClock(now);
  for (let slot = open + every * 60; slot < close; slot += every * 60) {
    if (minutes >= slot && minutes < slot + windowMin) {
      return `${date}@${String(Math.floor(slot / 60)).padStart(2, "0")}:${String(slot % 60).padStart(2, "0")}`;
    }
  }
  return null;
}

/** A once-a-day time ("HH:MM") falling in this 15-minute window → key, else null. */
function dueAt(time: string, now: Date, windowMin: number): string | null {
  const at = parseHm(time);
  if (at == null) return null;
  const { date, minutes } = istClock(now);
  return minutes >= at && minutes < at + windowMin
    ? `${date}@${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`
    : null;
}

export function dueLowStockSlot(s: OwnerAlertSettings, now: Date, windowMin = 15): string | null {
  if (!s.enabled || !s.low_stock_enabled) return null;
  for (const t of s.low_stock_times ?? []) {
    const key = dueAt(t, now, windowMin);
    if (key) return key;
  }
  return null;
}

export function dueDayEndSlot(s: OwnerAlertSettings, now: Date, windowMin = 15): string | null {
  if (!s.enabled || !s.day_end_enabled) return null;
  return dueAt(s.day_end_time, now, windowMin);
}

export function shouldSendInvoiceAlert(s: OwnerAlertSettings, amount: number): boolean {
  if (!s.enabled) return false;
  if (s.invoice_mode === "all") return true;
  if (s.invoice_mode === "above") return Number(amount) >= Math.max(0, Number(s.invoice_min_amount) || 0);
  return false;
}

export function formatInr(n: number): string {
  return `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
}

function totalsLine(t: CashierTotals): string {
  const parts = [`Sales ${formatInr(t.totalAmount)} (${t.totalBills} bill${t.totalBills === 1 ? "" : "s"})`];
  if (t.totalCash) parts.push(`Cash ${formatInr(t.totalCash)}`);
  if (t.totalUpi) parts.push(`UPI ${formatInr(t.totalUpi)}`);
  if (t.totalCard) parts.push(`Card ${formatInr(t.totalCard)}`);
  if (t.totalBalance > 0.5) parts.push(`Due ${formatInr(t.totalBalance)}`);
  if (t.totalSaleReturnAdjust > 0.5) parts.push(`Returns ${formatInr(t.totalSaleReturnAdjust)}`);
  if (t.refundAmount > 0.5) parts.push(`Refunds ${formatInr(t.refundAmount)}`);
  return parts.join(" · ");
}

export interface SalesmanTotal {
  name: string;
  amount: number;
  bills: number;
}

/** Group bills by salesman, biggest first. Bills without a salesman count as "No salesman". */
export function salesmanTotals(rows: Array<{ salesman?: string | null; net_amount?: number | null }>): SalesmanTotal[] {
  const map = new Map<string, SalesmanTotal>();
  for (const r of rows) {
    const name = r.salesman?.trim() || "No salesman";
    const cur = map.get(name.toLowerCase()) ?? { name, amount: 0, bills: 0 };
    cur.amount += Number(r.net_amount) || 0;
    cur.bills += 1;
    map.set(name.toLowerCase(), cur);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount);
}

/** "Salesmen: Ravi ₹12,300 · Amit ₹8,100 +2 more" (top 3). Empty when there is nothing to show. */
export function salesmanLine(list: SalesmanTotal[]): string {
  const named = list.filter((s) => s.name !== "No salesman");
  if (!named.length) return "";
  const top = named.slice(0, 3).map((s) => `${s.name} ${formatInr(s.amount)}`);
  const more = named.length - top.length;
  return `Salesmen: ${top.join(" · ")}${more > 0 ? ` +${more} more` : ""}`;
}

function withSalesmen(body: string, salesmen?: SalesmanTotal[]): string {
  const line = salesmen ? salesmanLine(salesmen) : "";
  return line ? `${body}\n${line}` : body;
}

export function cashierMessage(
  slotMinutes: number,
  t: CashierTotals,
  salesmen?: SalesmanTotal[],
): { title: string; body: string } {
  return { title: `Business report ${formatHm(slotMinutes)}`, body: withSalesmen(totalsLine(t), salesmen) };
}

export function dayEndMessage(date: string, t: CashierTotals, salesmen?: SalesmanTotal[]): { title: string; body: string } {
  return { title: `Day-end summary ${date.split("-").reverse().join("-")}`, body: withSalesmen(totalsLine(t), salesmen) };
}

export function lowStockMessage(rows: Array<{ product_name: string; brand?: string | null }>): {
  title: string;
  body: string;
} | null {
  if (!rows.length) return null;
  const names = rows.slice(0, 3).map((r) => (r.brand?.trim() ? `${r.product_name} (${r.brand.trim()})` : r.product_name));
  const more = rows.length - names.length;
  return {
    title: `${rows.length} product${rows.length === 1 ? "" : "s"} low on stock`,
    body: more > 0 ? `${names.join(", ")} +${more} more` : names.join(", "),
  };
}

export function invoiceMessage(sale: {
  sale_number: string;
  net_amount: number;
  customer_name?: string | null;
  payment_method?: string | null;
}): { title: string; body: string } {
  const who = sale.customer_name?.trim() || "Walk-in";
  const mode = sale.payment_method ? ` · ${String(sale.payment_method).replace(/_/g, " ")}` : "";
  return { title: `New bill ${sale.sale_number}`, body: `${formatInr(sale.net_amount)} · ${who}${mode}` };
}

/**
 * The name an alert shows for a shop: its short name (organizations.settings.short_name, as in
 * the app) when set, else its name.
 */
export function alertShopLabel(org: { name?: unknown; settings?: unknown } | null | undefined): string {
  const settings = org?.settings;
  const short =
    settings && typeof settings === "object" && !Array.isArray(settings) ? (settings as Record<string, unknown>).short_name : "";
  const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  return (clean(short) || clean(org?.name)).slice(0, 40).trim();
}

/** Title on a phone that gets alerts from several shops: "PRCM · New bill POS/26-27/7". */
export function titleForShop(title: string, shop: string): string {
  return shop ? `${shop} · ${title}` : title;
}

/**
 * The phones (FCM tokens) that are also turned on in another shop: an owner of several shops
 * could not tell which shop an alert came from. `rows` are active devices of any shop.
 */
export function tokensOfOtherShops(
  rows: ReadonlyArray<{ fcm_token?: unknown; organization_id?: unknown }> | null | undefined,
  organizationId: string,
): Set<string> {
  const out = new Set<string>();
  for (const r of rows ?? []) {
    if (typeof r.fcm_token === "string" && r.fcm_token && r.organization_id !== organizationId) out.add(r.fcm_token);
  }
  return out;
}

/** Minutes of a slot key "YYYY-MM-DD@HH:MM". */
export function slotMinutes(key: string): number {
  return parseHm(key.split("@")[1] ?? "") ?? 0;
}

/** How far back each 15-minute run looks for new reviews (overlap; the log sends each once). */
export const REVIEW_LOOKBACK_MIN = 45;

/** "★★★★☆ review · Riya" with the comment, bill number and where it was given. */
export function reviewMessage(review: {
  rating: number;
  comment?: string | null;
  tags?: string[] | null;
  source?: string | null;
  sale_number?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  salesman?: string | null;
}): { title: string; body: string } {
  const n = Math.max(1, Math.min(5, Math.round(Number(review.rating) || 0)));
  const who = review.customer_name?.trim() || "A customer";
  const title = `${n <= 2 ? "⚠️ " : ""}${"★".repeat(n)}${"☆".repeat(5 - n)} review · ${who}`;
  const comment = String(review.comment ?? "").replace(/\s+/g, " ").trim();
  const src = String(review.source ?? "").toLowerCase();
  const from = src.startsWith("whatsapp") ? "WhatsApp" : src === "customer_app" ? "Bill & Offers app" : "Bill link";
  const body = [
    comment ? `“${comment.slice(0, 120)}${comment.length > 120 ? "…" : ""}”` : (review.tags ?? []).filter(Boolean).join(", "),
    review.sale_number ? `Bill ${review.sale_number}` : "",
    n <= 2 && review.customer_phone ? `Call ${String(review.customer_phone).replace(/\D/g, "").slice(-10)}` : "",
    n <= 2 && review.salesman?.trim() ? `Salesman ${review.salesman.trim()}` : "",
    from,
  ]
    .filter(Boolean)
    .join(" · ");
  return { title, body };
}
