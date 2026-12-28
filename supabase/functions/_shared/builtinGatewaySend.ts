import { formatPhoneNumber } from "./whatsappPhone.ts";
import { planWappConnectSendSteps } from "./wappConnectSend.ts";
import { createSessionOrgResolver } from "./whatsappSessionOrg.ts";

/**
 * Client for the self-hosted wa-gateway (Baileys). One QR-linked session per organization, or one
 * for a whole shop group with Common WhatsApp on (SQL 106): see whatsappSessionOrg.ts.
 * Secrets: WA_GATEWAY_URL, WA_GATEWAY_KEY (edge function env only — never sent to the browser).
 */
export interface BuiltinSendInput {
  message?: string;
  fileUrl?: string;
  filename?: string;
  /** Invoice text as the PDF caption, one message (falls back to text + PDF when too long). */
  singleMessage?: boolean;
}

export interface BuiltinSendResult {
  success: boolean;
  error?: string;
  messageId?: string;
  responseData?: unknown;
}

/** Secret value → base URL; adds https:// when the secret was saved as a bare host. */
export function gatewayBaseUrl(raw: string | undefined): string {
  const url = (raw ?? "").trim().replace(/\/+$/, "");
  return url && !/^https?:\/\//i.test(url) ? `https://${url}` : url;
}

export function getGatewayConfig(): { url: string; key: string } | null {
  const url = gatewayBaseUrl(Deno.env.get("WA_GATEWAY_URL"));
  const key = (Deno.env.get("WA_GATEWAY_KEY") ?? "").trim();
  if (!url || !key) return null;
  return { url, key };
}

/**
 * Bulk sends can run on their own wa-gateway (a second Railway service) so promotions never share a
 * server with shop bill sends. Without WA_BULK_GATEWAY_URL / WA_BULK_GATEWAY_KEY they use the bill one.
 */
export function getBulkGatewayConfig(): { url: string; key: string } | null {
  const url = gatewayBaseUrl(Deno.env.get("WA_BULK_GATEWAY_URL"));
  const key = (Deno.env.get("WA_BULK_GATEWAY_KEY") ?? "").trim();
  return url && key ? { url, key } : getGatewayConfig();
}

/**
 * SQL 106: a shop in a group with Common WhatsApp on sends from its main shop's login. Asked from
 * the database with the service key (whatsapp_session_org); any failure means "the shop's own login".
 */
async function lookupSessionOrg(organizationId: string): Promise<string | null> {
  const url = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !key) return null;
  const res = await fetch(`${url}/rest/v1/rpc/whatsapp_session_org`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_organization_id: organizationId }),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return null;
  const value = await res.json();
  return typeof value === "string" ? value : null;
}

const sessionOrgs = createSessionOrgResolver(lookupSessionOrg);

/** The shop whose WhatsApp login this shop sends from (itself, or its group's main shop). */
export function whatsAppSessionOrg(organizationId: string): Promise<string> {
  return sessionOrgs.resolve(organizationId);
}

/** After the Common WhatsApp switch changes: forget the remembered answers in this instance. */
export function forgetWhatsAppSessionOrgs(): void {
  sessionOrgs.clear();
}

/** A PDF send downloads the file first, so allow a minute; the edge function itself dies at 150 s. */
const GATEWAY_TIMEOUT_MS = 60_000;
const GATEWAY_DOWN_MESSAGE =
  "Ezzy ERP WhatsApp server is not answering. It may be restarting, so try again in a few minutes";

export async function gatewayRequest(
  path: string,
  init: { method?: string; body?: unknown } = {},
  /** Another wa-gateway (e.g. the separate bulk server); defaults to WA_GATEWAY_URL / WA_GATEWAY_KEY. */
  config?: { url: string; key: string } | null,
  /**
   * ownSession: use the session named in the path as it is. Only for work on a shop's OWN old login
   * (unlinking it when the group moves to Common WhatsApp); every send goes through the default.
   */
  opts: { ownSession?: boolean } = {},
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const cfg = config === undefined ? getGatewayConfig() : config;
  if (!cfg) {
    return {
      ok: false,
      status: 503,
      data: { error: "Ezzy ERP WhatsApp server is not configured (WA_GATEWAY_URL / WA_GATEWAY_KEY)" },
    };
  }
  try {
    const sessionPath = opts.ownSession ? path : await sessionOrgs.rewritePath(path);
    const response = await fetch(`${cfg.url}${sessionPath}`, {
      method: init.method ?? "GET",
      headers: { "x-api-key": cfg.key, "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      // Without a limit a stuck server keeps the shop's Send button spinning until the function dies.
      signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
    });
    const text = await response.text();
    let data: Record<string, unknown> = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text.slice(0, 300) };
    }
    if (!response.ok && data.error === undefined && response.status >= 500) {
      // Railway's own error page (server crashed, restarting or overloaded), not an answer from the gateway.
      data.error = `${GATEWAY_DOWN_MESSAGE} (server error ${response.status})`;
    }
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return {
        ok: false,
        status: 504,
        data: { error: `${GATEWAY_DOWN_MESSAGE} (no answer in ${GATEWAY_TIMEOUT_MS / 1000} seconds)` },
      };
    }
    return {
      ok: false,
      status: 502,
      data: {
        error: `Ezzy ERP WhatsApp server is not reachable (${error instanceof Error ? error.message : "network error"})`,
      },
    };
  }
}

/** Same step plan as WappConnect: text then PDF, or one captioned PDF in single-message mode. */
export async function sendViaBuiltinGateway(
  organizationId: string,
  phone: string,
  input: BuiltinSendInput,
): Promise<BuiltinSendResult> {
  const normalizedPhone = formatPhoneNumber(phone);
  if (!normalizedPhone || normalizedPhone.length < 10) {
    return { success: false, error: "Invalid phone number format" };
  }

  const fileUrl = String(input.fileUrl ?? "").trim();
  const steps = planWappConnectSendSteps({
    hasFile: Boolean(fileUrl),
    message: String(input.message ?? ""),
    singleMessage: input.singleMessage === true,
  });
  if (steps.length === 0) {
    return { success: false, error: "Send requires a message and/or file URL" };
  }

  let lastMessageId: string | undefined;
  const responses: unknown[] = [];
  for (const step of steps) {
    const isFile = step.role === "file";
    const result = await gatewayRequest(
      `/sessions/${encodeURIComponent(organizationId)}/${isFile ? "send-file" : "send-text"}`,
      {
        method: "POST",
        body: isFile
          ? { phone: normalizedPhone, fileUrl, filename: input.filename || "document.pdf", caption: step.message }
          : { phone: normalizedPhone, message: step.message },
      },
    );
    responses.push(result.data);
    if (!result.ok || result.data.success === false) {
      return {
        success: false,
        error: friendlyGatewayError(String(result.data.error ?? `Gateway error (${result.status})`)),
        responseData: responses,
      };
    }
    lastMessageId = (result.data.messageId as string | undefined) ?? lastMessageId;
  }
  return { success: true, messageId: lastMessageId, responseData: responses };
}

/** Turns gateway errors into steps a shop owner can act on. */
export function friendlyGatewayError(raw: string): string {
  if (/not connected/i.test(raw)) {
    return "Ezzy ERP WhatsApp is not connected. Open Settings → WhatsApp and scan the QR code with the shop phone.";
  }
  if (/daily send limit/i.test(raw)) {
    return `${raw}. Sending resumes tomorrow (this limit protects the shop number from a WhatsApp ban).`;
  }
  return raw;
}
