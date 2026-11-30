/**
 * Pine Labs card machine in the app (SQL 92 + the pine-labs-terminal edge function).
 *
 * POS sends the amount to the shop's Pine Labs machine, waits while the customer pays on it, and
 * saves the bill as paid when the machine approves. The Security Token never reaches the browser:
 * the edge function holds it and makes the calls.
 *
 * Until SQL 92 is run and the machine is switched on in Settings → Payment, nothing changes in POS.
 */
import type { PineLabsMode } from "../../../supabase/functions/_shared/pineLabs";

export type { PineLabsMode };

export type PineLabsTerminal = { name: string; client_id: string };

export type PineLabsSettings = {
  enabled: boolean;
  environment: "uat" | "production";
  merchant_id: string;
  store_id: string;
  client_id: string;
  terminals: PineLabsTerminal[];
  auto_cancel_minutes: number;
};

export const EMPTY_PINE_LABS_SETTINGS: PineLabsSettings = {
  enabled: false,
  environment: "uat",
  merchant_id: "",
  store_id: "",
  client_id: "",
  terminals: [],
  auto_cancel_minutes: 5,
};

export function toPineLabsSettings(raw: unknown): PineLabsSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const terminals = Array.isArray(r.terminals) ? r.terminals : [];
  const minutes = Math.floor(Number(r.auto_cancel_minutes) || 5);
  return {
    enabled: r.enabled === true,
    environment: r.environment === "production" ? "production" : "uat",
    merchant_id: String(r.merchant_id ?? "").trim(),
    store_id: String(r.store_id ?? "").trim(),
    client_id: String(r.client_id ?? "").trim(),
    terminals: terminals
      .map((t) => ({ name: String((t as PineLabsTerminal)?.name ?? "").trim(), client_id: String((t as PineLabsTerminal)?.client_id ?? "").trim() }))
      .filter((t) => t.client_id),
    auto_cancel_minutes: Math.min(60, Math.max(1, minutes)),
  };
}

/** The machine can be used: switched on, with the ids Pine Labs needs. (The token is checked on the server.) */
export function pineLabsReady(s: PineLabsSettings | null | undefined): boolean {
  return !!s && s.enabled && !!s.merchant_id && !!s.store_id;
}

/** Every machine of the shop: the main one first, then the extra ones (no repeats). */
export function pineLabsMachines(s: PineLabsSettings | null | undefined): PineLabsTerminal[] {
  if (!s) return [];
  const out: PineLabsTerminal[] = [];
  const seen = new Set<string>();
  const add = (t: PineLabsTerminal) => {
    if (!t.client_id || seen.has(t.client_id)) return;
    seen.add(t.client_id);
    out.push(t);
  };
  if (s.client_id) add({ name: "Main machine", client_id: s.client_id });
  s.terminals.forEach(add);
  return out;
}

// ── This computer's machine (a shop with more than one) ────────────────────────────────────────────

const deviceKey = (orgId: string) => `ezzy-pine-labs-machine:${orgId}`;

export function readDevicePineLabsMachine(orgId: string, s: PineLabsSettings | null | undefined): string {
  const machines = pineLabsMachines(s);
  try {
    const saved = localStorage.getItem(deviceKey(orgId));
    if (saved && machines.some((m) => m.client_id === saved)) return saved;
  } catch {
    /* private mode: the main machine */
  }
  return machines[0]?.client_id ?? "";
}

export function saveDevicePineLabsMachine(orgId: string, clientId: string): void {
  try {
    if (clientId) localStorage.setItem(deviceKey(orgId), clientId);
    else localStorage.removeItem(deviceKey(orgId));
  } catch {
    /* private mode */
  }
}

// ── Database (settings, token) ─────────────────────────────────────────────────────────────────────

type DbError = { code?: string; message?: string } | null;
type Result<T> = PromiseLike<{ data: T; error: DbError }>;
export type PineLabsDb = {
  from: (t: string) => {
    select: (cols: string) => { eq: (c: string, v: string) => { maybeSingle: () => Result<unknown> } };
    upsert: (row: Record<string, unknown>, opts: { onConflict: string }) => PromiseLike<{ error: DbError }>;
  };
  rpc: (fn: string, args: Record<string, unknown>) => Result<unknown>;
};

/** SQL 92 has not been run (table or function missing). */
export function isMissingPineLabsSql(e: DbError): boolean {
  if (!e) return false;
  if (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST202" || e.code === "42883") return true;
  return /pine_labs/i.test(String(e.message || "")) && /does not exist|schema cache|not find/i.test(String(e.message || ""));
}

export type PineLabsSettingsRead = { settings: PineLabsSettings | null; missingSql: boolean };

export async function fetchPineLabsSettings(db: PineLabsDb, orgId: string): Promise<PineLabsSettingsRead> {
  const { data, error } = await db.from("pine_labs_settings").select("*").eq("organization_id", orgId).maybeSingle();
  if (error) {
    if (isMissingPineLabsSql(error)) return { settings: null, missingSql: true };
    throw new Error(error.message || "Could not read the Pine Labs settings");
  }
  return { settings: data ? toPineLabsSettings(data) : null, missingSql: false };
}

export async function savePineLabsSettings(db: PineLabsDb, orgId: string, s: PineLabsSettings, userId?: string | null): Promise<void> {
  const clean = toPineLabsSettings(s);
  const { error } = await db.from("pine_labs_settings").upsert(
    { organization_id: orgId, ...clean, updated_at: new Date().toISOString(), updated_by: userId ?? null },
    { onConflict: "organization_id" },
  );
  if (error) throw new Error(isMissingPineLabsSql(error) ? "Run SQL 92 (Pine Labs) in Supabase first." : error.message || "Settings not saved");
}

export async function savePineLabsToken(db: PineLabsDb, orgId: string, token: string): Promise<void> {
  const { error } = await db.rpc("save_pine_labs_token", { p_organization_id: orgId, p_security_token: token });
  if (error) throw new Error(isMissingPineLabsSql(error) ? "Run SQL 92 (Pine Labs) in Supabase first." : error.message || "Token not saved");
}

export async function fetchPineLabsTokenSaved(db: PineLabsDb, orgId: string): Promise<boolean> {
  const { data, error } = await db.rpc("pine_labs_token_saved", { p_organization_id: orgId });
  if (error) return false;
  return data === true;
}

/** Put the saved bill on the approved payment (best effort; the payment is already recorded). */
export async function linkPineLabsPayment(db: PineLabsDb, orgId: string, transactionId: string, saleId: string, saleNumber: string): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("link_pine_labs_payment", {
      p_organization_id: orgId,
      p_transaction_id: transactionId,
      p_sale_id: saleId,
      p_sale_number: saleNumber,
    });
    return !error && data === true;
  } catch {
    return false;
  }
}

// ── The machine (through the edge function) ────────────────────────────────────────────────────────

export type PineLabsPaymentInfo = {
  paymentMode: string | null;
  rrn: string | null;
  approvalCode: string | null;
  cardNumber: string | null;
  cardType: string | null;
  tid: string | null;
};

export type PineLabsStatusAnswer = {
  status: "pending" | "approved" | "failed" | "cancelled";
  message: string;
  ptrn: number | null;
  payment: PineLabsPaymentInfo | null;
  /** Cancel was asked but the machine had already taken up the bill. */
  cancelRefused?: boolean;
};

export type PineLabsUploadAnswer = { transactionId: string; ptrn: number; transactionNumber: string };

/** Calls the edge function; resolves with its JSON or throws its message. */
export type PineLabsInvoke = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;

export async function pineLabsSendBill(
  invoke: PineLabsInvoke,
  input: { organizationId: string; amount: number; mode: PineLabsMode; clientId?: string; counterName?: string | null; referencePrefix?: string; cashier?: string | null },
): Promise<PineLabsUploadAnswer> {
  const r = await invoke({ action: "upload", ...input });
  const ptrn = Number(r.ptrn);
  if (!r.transactionId || !Number.isFinite(ptrn) || ptrn <= 0) throw new Error(String(r.error || "Pine Labs did not accept the bill"));
  return { transactionId: String(r.transactionId), ptrn, transactionNumber: String(r.transactionNumber ?? "") };
}

const toStatus = (r: Record<string, unknown>): PineLabsStatusAnswer => {
  const status = r.status === "approved" || r.status === "failed" || r.status === "cancelled" ? r.status : "pending";
  return {
    status,
    message: String(r.message ?? ""),
    ptrn: Number.isFinite(Number(r.ptrn)) ? Number(r.ptrn) : null,
    payment: status === "approved" ? ((r.payment ?? null) as PineLabsPaymentInfo | null) : null,
    cancelRefused: r.cancelRefused === true,
  };
};

export async function pineLabsCheck(invoke: PineLabsInvoke, organizationId: string, transactionId: string): Promise<PineLabsStatusAnswer> {
  return toStatus(await invoke({ action: "status", organizationId, transactionId }));
}

export async function pineLabsCancel(invoke: PineLabsInvoke, organizationId: string, transactionId: string): Promise<PineLabsStatusAnswer> {
  return toStatus(await invoke({ action: "cancel", organizationId, transactionId }));
}

/** How POS goes on after the machine step. */
export type PineLabsCollectOutcome =
  | { kind: "approved"; transactionId: string; ptrn: number; method: "card" | "upi"; payment: PineLabsPaymentInfo | null }
  /** The cashier says it was paid on the machine by hand: save the bill as before. */
  | { kind: "manual" }
  /** Not paid: do not save the bill. */
  | { kind: "cancelled" };
