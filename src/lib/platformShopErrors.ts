import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcFunctionError } from "@/utils/fetchAllRows";

/**
 * Platform Admin "Shops with failures" card (growth plan Phase 1, error alerts).
 * Reads get_platform_shop_errors (SQL 227): app_error_logs counted per shop and step.
 */

export type ShopErrorKind = "bill_save" | "stock_check" | "backup" | "timeout" | "whatsapp_bill" | "other";

export type ShopErrorRow = {
  organization_id: string | null;
  shop: string;
  operation: string;
  errors: number;
  users: number;
  last_at: string;
  last_message: string | null;
};

export type ShopErrorSummary = {
  organizationId: string | null;
  shop: string;
  /** Serious failures only: bill saves, stock checks, backups, database time limits. */
  serious: number;
  byKind: Partial<Record<ShopErrorKind, number>>;
  users: number;
  lastAt: string;
  lastMessage: string | null;
  lastOperation: string;
};

export const SHOP_ERROR_KIND_LABELS: Record<ShopErrorKind, string> = {
  bill_save: "Bill save failed",
  stock_check: "Stock check failed",
  backup: "Backup failed",
  timeout: "Too slow (time limit)",
  whatsapp_bill: "Bill WhatsApp not sent",
  other: "Other",
};

const BILL_SAVE_OPS = new Set([
  "bill_save_failed",
  "bill_update_failed",
  "sale_invoice_save",
  "purchase_bill_save",
  "sale_return_save",
  "pos_save_metadata",
]);
const BACKUP_OPS = new Set(["auto_backup", "backup_to_drive", "scheduled_backup_dispatch"]);

export function shopErrorKind(operation: string): ShopErrorKind {
  const op = operation.trim().toLowerCase();
  if (BILL_SAVE_OPS.has(op) || op.startsWith("unhandled:save")) return "bill_save";
  if (op.startsWith("stock_check")) return "stock_check";
  if (BACKUP_OPS.has(op)) return "backup";
  if (op.startsWith("statement_timeout")) return "timeout";
  if (op === "bill_whatsapp_not_sent") return "whatsapp_bill";
  return "other";
}

export function isSeriousKind(kind: ShopErrorKind): boolean {
  return kind === "bill_save" || kind === "stock_check" || kind === "backup" || kind === "timeout";
}

/** One line per shop that had a serious failure, most failures first. */
export function summarizeShopErrors(rows: ShopErrorRow[]): ShopErrorSummary[] {
  const byShop = new Map<string, ShopErrorSummary & { lastSeriousAt: string }>();
  for (const r of rows) {
    const kind = shopErrorKind(r.operation);
    if (!isSeriousKind(kind)) continue;
    const key = r.organization_id ?? `name:${r.shop}`;
    const n = Number(r.errors) || 0;
    let s = byShop.get(key);
    if (!s) {
      s = {
        organizationId: r.organization_id,
        shop: r.shop,
        serious: 0,
        byKind: {},
        users: 0,
        lastAt: r.last_at,
        lastMessage: r.last_message,
        lastOperation: r.operation,
        lastSeriousAt: r.last_at,
      };
      byShop.set(key, s);
    }
    s.serious += n;
    s.byKind[kind] = (s.byKind[kind] ?? 0) + n;
    s.users = Math.max(s.users, Number(r.users) || 0);
    if (new Date(r.last_at).getTime() > new Date(s.lastSeriousAt).getTime()) {
      s.lastSeriousAt = r.last_at;
      s.lastAt = r.last_at;
      s.lastMessage = r.last_message;
      s.lastOperation = r.operation;
    }
  }
  return Array.from(byShop.values())
    .map(({ lastSeriousAt: _drop, ...s }) => s)
    .sort((a, b) => b.serious - a.serious || b.lastAt.localeCompare(a.lastAt));
}

export type PlatformShopErrorsResult =
  | { installed: true; shops: ShopErrorSummary[] }
  | { installed: false; shops: [] };

export async function fetchPlatformShopErrors(hours = 24): Promise<PlatformShopErrorsResult> {
  const { data, error } = await (supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: ShopErrorRow[] | null; error: { code?: string; message?: string } | null }>)(
    "get_platform_shop_errors",
    { p_hours: hours },
  );
  if (error) {
    if (isMissingRpcFunctionError(error)) return { installed: false, shops: [] };
    throw error;
  }
  return { installed: true, shops: summarizeShopErrors(data ?? []) };
}
