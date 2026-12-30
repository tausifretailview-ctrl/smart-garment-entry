import { logError } from "@/lib/errorLogger";
import { isStatementTimeout } from "@/utils/statementTimeout";

/**
 * Database time-limit errors (statement timeout, 57014) used to show only a red toast, so nobody
 * could tell which shop or screen hit the limit (Lovable counted ~100 in 6 hours, 27 Dec 2026).
 * Each one is now written to app_error_logs as `statement_timeout_read` / `statement_timeout_write`
 * with the data it was loading, so Platform Admin and the timeout check SQL can name them.
 *
 * Kept small on purpose: one row per data (query key head) per minute, and at most
 * {@link MAX_TIMEOUT_LOGS_PER_HOUR} per tab per hour.
 */

export const TIMEOUT_LOG_GAP_MS = 60_000;
export const MAX_TIMEOUT_LOGS_PER_HOUR = 30;

type Throttle = { lastByKey: Map<string, number>; hourStart: number; hourCount: number };

export function createTimeoutLogThrottle(): Throttle {
  return { lastByKey: new Map(), hourStart: 0, hourCount: 0 };
}

/** True when this timeout should be written down (and counts it). */
export function takeTimeoutLogSlot(t: Throttle, key: string, now: number): boolean {
  if (now - t.hourStart >= 3_600_000) {
    t.hourStart = now;
    t.hourCount = 0;
  }
  if (t.hourCount >= MAX_TIMEOUT_LOGS_PER_HOUR) return false;
  const last = t.lastByKey.get(key);
  if (last !== undefined && now - last < TIMEOUT_LOG_GAP_MS) return false;
  t.lastByKey.set(key, now);
  t.hourCount += 1;
  return true;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** First query key part, plus the shop id when the key carries one. */
export function describeQueryKey(queryKey: readonly unknown[] | undefined): {
  data: string;
  organizationId?: string;
  keyText: string;
} {
  const parts = Array.isArray(queryKey) ? queryKey : [];
  const data = String(parts[0] ?? "unknown").slice(0, 80);
  const organizationId = parts.find((p): p is string => typeof p === "string" && UUID_RE.test(p));
  let keyText = "";
  try {
    keyText = JSON.stringify(parts.slice(0, 6)).slice(0, 300);
  } catch {
    keyText = data;
  }
  return { data, organizationId, keyText };
}

const throttle = createTimeoutLogThrottle();

export function logStatementTimeout(
  kind: "read" | "write",
  queryKey: readonly unknown[] | undefined,
  error: unknown,
  extra: Record<string, unknown> = {},
): void {
  const { data, organizationId, keyText } = describeQueryKey(queryKey);
  if (!takeTimeoutLogSlot(throttle, `${kind}:${data}`, Date.now())) return;
  void logError(
    {
      operation: kind === "read" ? "statement_timeout_read" : "statement_timeout_write",
      organizationId,
      additionalContext: { data, query_key: keyText, ...extra },
    },
    error,
  );
}

/**
 * For a database call whose error is caught and replaced by a fallback (so it never reaches the
 * query cache): write it down when it was a time-limit error. `data` names the call.
 */
export function logIfStatementTimeout(data: string, organizationId: string | null | undefined, error: unknown): void {
  if (!isStatementTimeout(error)) return;
  logStatementTimeout("read", [data, organizationId ?? null], error, { caught: true });
}

/** Postgres 42501: missing grant, or a shop guard refusing a login that isn't a member. */
export function isPermissionDenied(error: unknown): boolean {
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  if (e.code === "42501") return true;
  const msg = typeof e.message === "string" ? e.message : "";
  return /permission denied|not authorized for this organization/i.test(msg);
}

const deniedThrottle = createTimeoutLogThrottle();

/**
 * "Permission denied" from a database routine was never written down, so we could not tell which
 * login and shop it was (Lovable flagged get_purchase_bills_dashboard_page and
 * get_customer_segment_counts, 30 Dec 2026; both are granted, so it is the shop guard).
 * Logged as `rpc_permission_denied` with the routine and shop id, same throttle as timeouts.
 */
export function logIfPermissionDenied(rpc: string, organizationId: string | null | undefined, error: unknown): void {
  if (!isPermissionDenied(error)) return;
  if (!takeTimeoutLogSlot(deniedThrottle, rpc, Date.now())) return;
  void logError(
    {
      operation: "rpc_permission_denied",
      organizationId: organizationId ?? undefined,
      additionalContext: { data: rpc },
    },
    error,
  );
}
