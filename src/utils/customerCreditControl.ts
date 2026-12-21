/**
 * Customer credit control for every shop (not only Industrial mode).
 *
 * Settings → Sale → "Customer credit limit & due days" (`sale_settings.customer_credit_control`):
 *  - limit_action:   what a Sale Bill does when it takes the party over its Credit limit.
 *  - overdue_action: what a Sale Bill does when the party has bills unpaid past Credit days.
 * Each is "off", "warn" (user can still save) or "block" (only admin can save).
 * The Credit limit / Credit days fields show in Customer Master when either is on
 * (and always in Industrial mode, which keeps its own limit setting unless this one is set).
 */
import { daysPastDue, type IndustrialModeSettings } from "./industrialMode";

export type CreditControlAction = "off" | "warn" | "block";

export interface CustomerCreditControlConfig {
  limit_action?: CreditControlAction;
  overdue_action?: CreditControlAction;
}

export interface CustomerCreditControl {
  /** Credit limit / Credit days fields shown in Customer Master. */
  fieldsVisible: boolean;
  /** Contact person / PAN shown too (Industrial mode only). */
  industrial: boolean;
  limitAction: CreditControlAction;
  overdueAction: CreditControlAction;
  /** Bill due date = bill date + party credit days. */
  autoDueDate: boolean;
}

const ACTIONS: CreditControlAction[] = ["off", "warn", "block"];
const asAction = (v: unknown): CreditControlAction | undefined =>
  typeof v === "string" && (ACTIONS as string[]).includes(v) ? (v as CreditControlAction) : undefined;

export function readCustomerCreditControlConfig(saleSettings: unknown): CustomerCreditControlConfig {
  const raw =
    saleSettings && typeof saleSettings === "object"
      ? (saleSettings as { customer_credit_control?: unknown }).customer_credit_control
      : null;
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  return { limit_action: asAction(r.limit_action), overdue_action: asAction(r.overdue_action) };
}

export function resolveCustomerCreditControl(
  industrial: Pick<IndustrialModeSettings, "enabled" | "credit_limit_action" | "auto_due_date">,
  config: CustomerCreditControlConfig | null | undefined,
): CustomerCreditControl {
  const limitAction: CreditControlAction =
    asAction(config?.limit_action) ?? (industrial.enabled ? industrial.credit_limit_action : "off");
  const overdueAction: CreditControlAction = asAction(config?.overdue_action) ?? "off";
  return {
    fieldsVisible: industrial.enabled || limitAction !== "off" || overdueAction !== "off",
    industrial: industrial.enabled,
    limitAction,
    overdueAction,
    autoDueDate: industrial.enabled && industrial.auto_due_date,
  };
}

/** One open bill of the party, as read for the overdue check. */
export interface OpenBillRow {
  id: string;
  sale_number: string | null;
  sale_date: string | null;
  net_amount: number | null;
  paid_amount: number | null;
  sale_return_adjust: number | null;
  /** Receipts entered against this bill (Customer Payment), when more than paid_amount. */
  voucher_paid?: number | null;
}

export interface OverdueSummary {
  count: number;
  amount: number;
  /** Most days any bill is past its due date. */
  maxDays: number;
  oldestBillNo: string | null;
}

export const NO_OVERDUE: OverdueSummary = { count: 0, amount: 0, maxDays: 0, oldestBillNo: null };

function addDaysIso(saleDate: string, days: number): string | null {
  const d = new Date(saleDate);
  if (Number.isNaN(d.getTime())) return null;
  const local = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  local.setDate(local.getDate() + days);
  const mm = String(local.getMonth() + 1).padStart(2, "0");
  const dd = String(local.getDate()).padStart(2, "0");
  return `${local.getFullYear()}-${mm}-${dd}`;
}

/**
 * Bills unpaid past bill date + party credit days.
 * `balanceCap` is the party's balance now: receipts taken "on account" (not against a bill)
 * leave bills looking unpaid, so the overdue amount never goes above what the party owes.
 */
export function summarizeOverdueBills(
  bills: OpenBillRow[],
  creditDays: number | null | undefined,
  options: { today?: Date; balanceCap?: number | null; skipBillId?: string | null } = {},
): OverdueSummary {
  const days = Number(creditDays);
  if (creditDays == null || !Number.isFinite(days) || days < 0) return { ...NO_OVERDUE };
  const today = options.today ?? new Date();
  let count = 0;
  let amount = 0;
  let maxDays = 0;
  let oldestBillNo: string | null = null;
  for (const b of bills) {
    if (!b.sale_date || (options.skipBillId && b.id === options.skipBillId)) continue;
    const paid = Math.max(Number(b.paid_amount) || 0, Number(b.voucher_paid) || 0);
    const open = (Number(b.net_amount) || 0) - paid - (Number(b.sale_return_adjust) || 0);
    if (open < 1) continue;
    const due = addDaysIso(b.sale_date, Math.floor(days));
    const late = daysPastDue(due, b.sale_date, today);
    if (late <= 0) continue;
    count += 1;
    amount += open;
    if (late > maxDays) {
      maxDays = late;
      oldestBillNo = b.sale_number;
    }
  }
  if (options.balanceCap != null && Number.isFinite(Number(options.balanceCap))) {
    amount = Math.min(amount, Math.max(0, Number(options.balanceCap)));
  }
  amount = Math.round(amount * 100) / 100;
  if (amount < 1) return { ...NO_OVERDUE };
  return { count, amount, maxDays, oldestBillNo };
}

/** Columns to write from Customer Master: Contact person / PAN only in Industrial mode. */
export function creditTermsPatch<T extends { credit_limit: number | null; credit_days: number | null }>(
  terms: T | null,
  industrial: boolean,
): Partial<T> | null {
  if (!terms) return null;
  if (industrial) return terms;
  return { credit_limit: terms.credit_limit, credit_days: terms.credit_days } as Partial<T>;
}
