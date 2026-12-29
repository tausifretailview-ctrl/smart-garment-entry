import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { bulkAccess, type Db, MEDIA_LABEL, markRepliedAsRead, normalizePhone, setOptOut, storeChatMessage } from "../_shared/bulkWhatsAppDb.ts";
import { optOutKeyword } from "../_shared/bulkOptOutKeyword.ts";
import {
  isInternalDispatch,
  isServiceRoleRequest,
  parseDispatchTicketFromBody,
  parseDispatchTicketHeader,
} from "../_shared/internalDispatch.ts";
import {
  accountColumns,
  createOfficialCampaign,
  graph,
  type GraphResult,
  listTemplates,
  loadOfficialAccount,
  loadOfficialConfig,
  markDisconnected,
  NOT_CONNECTED,
  type OfficialConfig,
  ownMediaProblem,
  pauseOfficialCampaign,
  phonesOfAccount,
  readMedia,
  refreshOfficialAccount,
  runDueOfficialCampaigns,
  runOfficialCampaign,
} from "../_shared/officialBulk.ts";
import {
  buildTemplateRequest,
  GRAPH_URL,
  officialMediaProblem,
  type OfficialMedia,
  type OfficialTemplateDraft,
  type OfficialWebhook,
  readMetaError,
  readOfficialWebhook,
  templateProblems,
} from "../_shared/officialWhatsApp.ts";

/**
 * Official WhatsApp API for shops (Meta Cloud API, Embedded Signup). Three callers:
 *  - Meta: GET verifies the webhook, POST with x-hub-signature-256 brings ticks, replies and account news;
 *  - pg_cron: {action: "tick"} with a one-time ticket sends the campaigns that are due;
 *  - the Bulk WhatsApp page (user JWT): connect, templates, new campaign.
 * The shop's Meta key never leaves the server functions. Secret needed: META_APP_SECRET.
 */
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const metaFailure = (r: GraphResult) => json({ error: r.answered ? r.message || `Meta error ${r.code}` : "Meta did not answer. Try again" }, 502);

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin: Db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");

  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const cfg = await loadOfficialConfig(admin);
    const ok = q.get("hub.mode") === "subscribe" && cfg.verifyToken !== "" && q.get("hub.verify_token") === cfg.verifyToken;
    return new Response(ok ? (q.get("hub.challenge") ?? "") : "Forbidden", { status: ok ? 200 : 403 });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const raw = await req.text();
  const signature = req.headers.get("x-hub-signature-256");
  if (signature !== null) {
    if (!(await validSignature(raw, signature))) return json({ error: "Bad signature" }, 401);
    try {
      await handleWebhook(admin, readOfficialWebhook(JSON.parse(raw)));
    } catch (e) {
      // 500 makes Meta send it again later.
      console.error("[whatsapp-official] webhook failed:", (e as Error).message);
      return json({ error: "Try again" }, 500);
    }
    return json({ success: true });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const action = String(body.action ?? "");

  if (action === "tick") {
    if (!(await isCronCall(req, body, admin))) return json({ error: "Unauthorized" }, 401);
    return json({ success: true, sent: await runDueOfficialCampaigns(admin, await loadOfficialConfig(admin)) });
  }

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const { data: userData } = jwt ? await admin.auth.getUser(jwt) : { data: null };
  const userId = userData?.user?.id as string | undefined;
  if (!userId) return json({ error: "Unauthorized" }, 401);

  const cfg = await loadOfficialConfig(admin);
  const isPlatformAdmin = async () => (await admin.rpc("has_role", { _user_id: userId, _role: "platform_admin" })).data === true;
  if (action === "platform-status") {
    if (!(await isPlatformAdmin())) return json({ error: "Only platform admins can open this" }, 403);
    return await platformStatus(admin, cfg);
  }

  const organizationId = String(body.organizationId ?? "").trim();
  if (!organizationId) return json({ error: "organizationId is required" }, 400);
  const access = await bulkAccess(admin, userId, organizationId);
  if (!access.allowed) return json({ error: "You do not have the Bulk WhatsApp right in this organization" }, 403);

  const configured = Boolean(cfg.appId && cfg.configId && cfg.appSecret);
  const available = configured && (cfg.live || cfg.testOrgIds.includes(organizationId) || (await isPlatformAdmin()));
  const linked = await loadOfficialAccount(admin, organizationId);

  if (action === "status") {
    if (!available && !linked) return json({ available: false });
    return await shopStatus(admin, cfg, organizationId, access.isAdmin, linked, body.refresh === true);
  }
  if (!available && !linked) return json({ error: "The official WhatsApp API is not open for this shop yet" }, 403);
  const { data: org } = await admin.from("organizations").select("is_suspended").eq("id", organizationId).maybeSingle();
  if (org?.is_suspended) return json({ error: "This account is suspended. Please contact Ezzy ERP." }, 403);

  if (action === "connect" || action === "finish" || action === "disconnect") {
    if (!access.isAdmin) return json({ error: "Only the owner or an admin of the shop can do this" }, 403);
    if (action === "connect") return await connect(admin, cfg, organizationId, userId, body);
    if (action === "finish") return await finish(admin, cfg, organizationId, userId, body);
    return await disconnect(admin, cfg, organizationId);
  }

  if (!linked) return json({ error: NOT_CONNECTED }, 400);
  const { account, token } = linked;

  if (action === "templates") {
    const listed = await listTemplates(cfg, account.waba_id, token);
    if ("error" in listed) return await accountFailure(admin, organizationId, listed.error);
    return json({ success: true, templates: listed.templates, media: account.template_media ?? {} });
  }
  if (action === "template-create") {
    return await createTemplate(admin, cfg, organizationId, account.waba_id, token, account.template_media ?? {}, body);
  }
  if (action === "template-delete") {
    const q = new URLSearchParams({ name: String(body.name ?? ""), hsm_id: String(body.id ?? "") });
    const res = await graph(cfg, `${account.waba_id}/message_templates?${q}`, { token, method: "DELETE" });
    return res.ok ? json({ success: true }) : await accountFailure(admin, organizationId, res);
  }
  if (action === "create") {
    const result = await createOfficialCampaign(admin, cfg, { organizationId, userId }, {
      name: body.name,
      templateName: body.templateName,
      language: body.language,
      values: body.values,
      media: readMedia(body.media),
      recipients: body.recipients,
      startAt: body.startAt,
    });
    // Start now rather than at the next minute; pg_cron carries on from there.
    if (result.status === 200 && !result.body.startAt) {
      // deno-lint-ignore no-explicit-any
      const runtime = (globalThis as any).EdgeRuntime;
      runtime?.waitUntil?.(runOfficialCampaign(admin, cfg, String(result.body.campaignId), Date.now() + 50_000));
    }
    return json(result.body, result.status);
  }
  return json({ error: "Unknown action" }, 400);
});

/** Meta's error for the page; an ended key also shows as disconnected from now on. */
async function accountFailure(admin: Db, organizationId: string, res: GraphResult) {
  if (res.code !== 190) return metaFailure(res);
  await markDisconnected(admin, organizationId, "Meta says the connection has ended. Connect again");
  return json({ error: readMetaError(190).text.replace(", then Resume", "") }, 400);
}

async function isCronCall(req: Request, body: unknown, admin: Db): Promise<boolean> {
  if (isInternalDispatch(req) || isServiceRoleRequest(req)) return true;
  const ticket = parseDispatchTicketHeader(req) ?? parseDispatchTicketFromBody(body);
  if (!ticket) return false;
  const { data, error } = await admin.rpc("consume_backup_dispatch_ticket", { p_id: ticket.id, p_token: ticket.token });
  return !error && data === true;
}

async function validSignature(raw: string, header: string): Promise<boolean> {
  const secret = (Deno.env.get("META_APP_SECRET") ?? "").trim();
  const hex = /^sha256=([0-9a-f]{64})$/i.exec(header.trim())?.[1];
  if (!secret || !hex) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16));
  return await crypto.subtle.verify("HMAC", key, bytes, enc.encode(raw));
}

// ---------------------------------------------------------------------------------- webhook

async function handleWebhook(admin: Db, hook: OfficialWebhook) {
  if (hook.statuses.length) {
    const failures = new Map(
      hook.statuses.filter((s) => s.status === "failed" && s.ref).map((s) => [s.ref, readMetaError(s.errorCode, s.errorMessage)]),
    );
    const { data: rows, error } = await admin.rpc("official_bulk_apply_statuses", {
      p_statuses: hook.statuses.map((s) => ({
        ref: s.ref,
        message_id: s.messageId,
        status: s.status,
        at: s.at,
        error: s.status === "failed" ? readMetaError(s.errorCode, s.errorMessage).text : null,
      })),
    });
    if (error) throw new Error(error.message);
    for (const row of (rows ?? []) as { recipient_id: string; campaign_id: string; organization_id: string; phone: string }[]) {
      const failure = failures.get(row.recipient_id);
      // Payment, limits and account trouble often come only here, after Meta first took the message.
      if (failure?.kind === "stop") await pauseOfficialCampaign(admin, row.campaign_id, failure.text);
      if (failure?.kind === "optout") await setOptOut(admin, [row.organization_id], row.phone, true, "whatsapp");
    }
  }

  for (const msg of hook.incoming) {
    const { data: account, error } = await admin
      .from("whatsapp_official_accounts")
      .select("organization_id, connected_by, on_business_app")
      .eq("phone_number_id", msg.phoneNumberId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const phone = normalizePhone(msg.phone);
    if (!account || !phone) continue;
    const organizationId = account.organization_id as string;
    const { data: hits, error: hitsError } = await admin
      .from("bulk_whatsapp_recipients")
      .select("name, sent_at, bulk_whatsapp_campaigns!inner(user_id)")
      .eq("organization_id", organizationId)
      .eq("phone", phone)
      .like("wa_message_id", "wamid.%")
      .order("sent_at", { ascending: false, nullsFirst: false })
      .limit(1);
    if (hitsError) throw new Error(hitsError.message);
    const hit = hits?.[0];
    // A number still open in the WhatsApp Business app also gets the shop's private chats: keep only
    // customers who got an offer. A number that lives only at Meta is read nowhere else, so keep all.
    if (!hit && account.on_business_app) continue;
    const userId = (hit?.bulk_whatsapp_campaigns?.user_id ?? account.connected_by) as string | null;
    if (!userId) continue;
    await markRepliedAsRead(admin, { officialOrgId: organizationId }, phone, msg.at);
    const keyword = optOutKeyword(msg.text);
    if (keyword) await setOptOut(admin, [organizationId], phone, keyword === "stop", "reply");
    const failed = await storeChatMessage(admin, {
      organizationId,
      userId,
      phone,
      name: (hit?.name as string | null)?.trim() || msg.name,
      fromMe: false,
      text: msg.text,
      mediaType: msg.mediaType && MEDIA_LABEL[msg.mediaType] ? msg.mediaType : null,
      messageId: msg.messageId || null,
      at: msg.at,
    });
    if (failed) throw new Error(failed);
  }

  for (const news of hook.accounts) {
    await admin
      .from("whatsapp_official_accounts")
      .update({ status: news.note ? "disconnected" : "connected", status_note: news.note, updated_at: new Date().toISOString() })
      .eq("waba_id", news.wabaId);
  }
}

// ---------------------------------------------------------------------------------- the shop's account

async function shopStatus(
  admin: Db,
  cfg: OfficialConfig,
  organizationId: string,
  isAdmin: boolean,
  linked: Awaited<ReturnType<typeof loadOfficialAccount>>,
  refresh: boolean,
) {
  const account = linked
    ? await refreshOfficialAccount(admin, cfg, linked, refresh ? 0 : 10 * 60_000)
    : (await admin.from("whatsapp_official_accounts").select("*").eq("organization_id", organizationId).maybeSingle()).data;
  let usedToday = 0;
  if (linked) {
    const { data } = await admin.rpc("official_bulk_day_usage", { p_organization_id: organizationId });
    usedToday = data?.[0]?.used ?? 0;
  }
  return json({
    available: true,
    isAdmin,
    appId: cfg.appId,
    configId: cfg.configId,
    version: cfg.version,
    usedToday,
    account: account && {
      phone: account.display_phone_number,
      name: account.verified_name,
      wabaId: account.waba_id,
      quality: account.quality_rating,
      messagingLimit: account.messaging_limit,
      onBusinessApp: account.on_business_app,
      connected: account.status === "connected",
      note: account.status_note,
      tokenExpiresAt: account.token_expires_at,
      delivered: Boolean(account.first_delivered_at),
    },
  });
}

interface Pending {
  token: string;
  wabaId: string;
  businessId: string | null;
  expiresAt: string | null;
}

/** Step 1: the code of Meta's pop-up → the shop's key, checked to really open this WhatsApp account. */
async function connect(admin: Db, cfg: OfficialConfig, organizationId: string, userId: string, body: Record<string, unknown>) {
  const code = String(body.code ?? "");
  if (!code) return json({ error: "Meta did not finish the sign-up. Try again" }, 400);
  const q = new URLSearchParams({ client_id: cfg.appId, client_secret: cfg.appSecret, code });
  const exchanged = await graph(cfg, `oauth/access_token?${q}`);
  const token = String(exchanged.data?.access_token ?? "");
  if (!exchanged.ok || !token) return metaFailure(exchanged);

  const debug = await graph(cfg, `debug_token?${new URLSearchParams({ input_token: token })}`, { token: `${cfg.appId}|${cfg.appSecret}` });
  const info = debug.data?.data ?? {};
  if (!debug.ok || String(info.app_id ?? "") !== cfg.appId || info.is_valid === false) return metaFailure(debug);
  const wabaIds = ((info.granular_scopes ?? []) as { scope?: string; target_ids?: string[] }[])
    .filter((s) => String(s.scope).startsWith("whatsapp_business_"))
    .flatMap((s) => s.target_ids ?? [])
    .map(String);
  // The pop-up's own message can get lost (some phone browsers), so the key itself says which account it is for.
  const wabaId = String(body.wabaId ?? "") || wabaIds[0] || "";
  if (!wabaId || (wabaIds.length && !wabaIds.includes(wabaId))) {
    return json({ error: "Meta did not share a WhatsApp account. Try again and finish every step in the Meta window" }, 400);
  }
  const pending: Pending = {
    token,
    wabaId,
    businessId: body.businessId ? String(body.businessId) : null,
    expiresAt: Number(info.expires_at) > 0 ? new Date(Number(info.expires_at) * 1000).toISOString() : null,
  };
  const { error } = await admin.from("whatsapp_official_secrets").upsert(
    {
      organization_id: organizationId,
      pending_token: pending.token,
      pending_waba_id: pending.wabaId,
      pending_business_id: pending.businessId,
      pending_expires_at: pending.expiresAt,
      pending_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "organization_id" },
  );
  if (error) return json({ error: "The official WhatsApp API needs the new SQL from the update. Ask your admin to run it." }, 500);
  return await activate(admin, cfg, organizationId, userId, pending, String(body.phoneNumberId ?? ""), "");
}

/** Step 2, only when Meta's answer left something open: which number, or its old two-step PIN. */
async function finish(admin: Db, cfg: OfficialConfig, organizationId: string, userId: string, body: Record<string, unknown>) {
  const { data: s } = await admin.from("whatsapp_official_secrets").select("*").eq("organization_id", organizationId).maybeSingle();
  if (!s?.pending_token || Date.now() - Date.parse(s.pending_at) > 60 * 60_000) {
    return json({ error: "This sign-up is too old. Press Connect again" }, 400);
  }
  const pending: Pending = {
    token: s.pending_token,
    wabaId: s.pending_waba_id,
    businessId: s.pending_business_id,
    expiresAt: s.pending_expires_at,
  };
  const pin = String(body.pin ?? "").replace(/\D/g, "");
  if (body.pin !== undefined && pin.length !== 6) return json({ error: "The PIN has 6 digits" }, 400);
  return await activate(admin, cfg, organizationId, userId, pending, String(body.phoneNumberId ?? ""), pin);
}

async function activate(
  admin: Db,
  cfg: OfficialConfig,
  organizationId: string,
  userId: string,
  pending: Pending,
  phoneNumberId: string,
  pin: string,
) {
  const { token, wabaId } = pending;
  const listed = await phonesOfAccount(cfg, wabaId, token);
  if (!listed.ok) return metaFailure(listed);
  const phones = (listed.data.data ?? []) as Record<string, unknown>[];
  if (!phones.length) return json({ error: "This WhatsApp account has no number yet. Press Connect again and add a number" }, 400);
  const phone = phones.find((p) => p.id === phoneNumberId) ?? (phones.length === 1 ? phones[0] : null);
  if (!phone) {
    return json({
      success: true,
      next: "number",
      numbers: phones.map((p) => ({ id: p.id, phone: p.display_phone_number, name: p.verified_name })),
    });
  }

  const { data: taken } = await admin
    .from("whatsapp_official_accounts")
    .select("organization_id, status")
    .eq("phone_number_id", phone.id)
    .neq("organization_id", organizationId)
    .maybeSingle();
  if (taken?.status === "connected") {
    return json({ error: "This number is already connected to another shop in Ezzy ERP. Disconnect it there first" }, 400);
  }

  const subscribed = await graph(cfg, `${wabaId}/subscribed_apps`, { token, method: "POST" });
  if (!subscribed.ok) return metaFailure(subscribed);

  // A number still used in the WhatsApp Business app is already registered; a new one must be.
  let usedPin: string | null = null;
  if (phone.is_on_biz_app !== true && !(phone.platform_type === "CLOUD_API" && phone.status === "CONNECTED")) {
    usedPin = pin || String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    const registered = await graph(cfg, `${phone.id}/register`, {
      token,
      method: "POST",
      body: { messaging_product: "whatsapp", pin: usedPin },
    });
    if (!registered.ok) {
      if (registered.code === 133005) return json({ success: true, next: "pin", wrongPin: Boolean(pin), phoneNumberId: phone.id });
      return metaFailure(registered);
    }
  }

  if (taken) await admin.from("whatsapp_official_accounts").delete().eq("organization_id", taken.organization_id);
  const now = new Date().toISOString();
  const { error } = await admin.from("whatsapp_official_accounts").upsert(
    {
      organization_id: organizationId,
      waba_id: wabaId,
      business_id: pending.businessId,
      phone_number_id: phone.id,
      ...accountColumns(phone),
      status: "connected",
      status_note: null,
      token_expires_at: pending.expiresAt,
      connected_by: userId,
      connected_at: now,
    },
    { onConflict: "organization_id" },
  );
  if (error) return json({ error: error.message }, 500);
  const { error: secretError } = await admin.from("whatsapp_official_secrets").upsert(
    {
      organization_id: organizationId,
      access_token: token,
      ...(usedPin ? { pin: usedPin } : {}),
      pending_token: null,
      pending_waba_id: null,
      pending_business_id: null,
      pending_expires_at: null,
      pending_at: null,
      updated_at: now,
    },
    { onConflict: "organization_id" },
  );
  if (secretError) return json({ error: secretError.message }, 500);
  // Meta asks for both syncs within a day of connecting a WhatsApp Business app number, or the number is
  // dropped again. Nothing of it is kept: the webhook does not read contacts or old chats.
  if (phone.is_on_biz_app === true) {
    for (const sync_type of ["smb_app_state_sync", "history"]) {
      const synced = await graph(cfg, `${phone.id}/smb_app_data`, { token, method: "POST", body: { messaging_product: "whatsapp", sync_type } });
      if (!synced.ok) console.warn("[whatsapp-official]", sync_type, "sync:", synced.code, synced.message);
    }
  }
  return json({ success: true, next: "done" });
}

/** Forgets the key here. The WhatsApp account itself stays the shop's own at Meta. */
async function disconnect(admin: Db, cfg: OfficialConfig, organizationId: string) {
  const linked = await loadOfficialAccount(admin, organizationId);
  if (linked) await graph(cfg, `${linked.account.waba_id}/subscribed_apps`, { token: linked.token, method: "DELETE" });
  const { data: open } = await admin
    .from("whatsapp_official_campaigns")
    .select("campaign_id")
    .eq("organization_id", organizationId)
    .not("next_run_at", "is", null);
  for (const c of open ?? []) await pauseOfficialCampaign(admin, c.campaign_id, `${NOT_CONNECTED}, then Resume`);
  await admin.from("whatsapp_official_secrets").delete().eq("organization_id", organizationId);
  const { error } = await admin.from("whatsapp_official_accounts").delete().eq("organization_id", organizationId);
  return error ? json({ error: error.message }, 500) : json({ success: true });
}

// ---------------------------------------------------------------------------------- templates

async function createTemplate(
  admin: Db,
  cfg: OfficialConfig,
  organizationId: string,
  wabaId: string,
  token: string,
  known: Record<string, OfficialMedia>,
  body: Record<string, unknown>,
) {
  const d = (body.draft ?? {}) as Record<string, unknown>;
  const headerType = ["TEXT", "IMAGE", "VIDEO", "DOCUMENT"].includes(String(d.headerType)) ? String(d.headerType) : "NONE";
  const draft: OfficialTemplateDraft = {
    name: String(d.name ?? ""),
    language: String(d.language ?? "en"),
    headerType: headerType as OfficialTemplateDraft["headerType"],
    headerText: String(d.headerText ?? ""),
    body: String(d.body ?? ""),
    examples: Object.fromEntries(Object.entries((d.examples ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v ?? "")])),
    footer: String(d.footer ?? ""),
    buttons: (Array.isArray(d.buttons) ? d.buttons : []).slice(0, 2).map((b) => ({
      type: b?.type === "PHONE_NUMBER" ? "PHONE_NUMBER" : "URL",
      text: String(b?.text ?? ""),
      value: String(b?.value ?? ""),
    })),
  };
  const problems = templateProblems(draft);
  if (problems.length) return json({ error: problems[0] }, 400);

  let handle: string | null = null;
  const media = readMedia(body.media);
  if (headerType !== "NONE" && headerType !== "TEXT") {
    if (!media) return json({ error: "Attach a sample poster. Meta checks it with the text" }, 400);
    const problem = ownMediaProblem(organizationId, media.url) ?? officialMediaProblem(draft.headerType, media.type);
    if (problem) return json({ error: problem }, 400);
    const uploaded = await uploadSample(cfg, media);
    if (typeof uploaded !== "string") return metaFailure(uploaded);
    handle = uploaded;
  }
  const request = buildTemplateRequest(draft, handle);
  const res = await graph(cfg, `${wabaId}/message_templates`, { token, method: "POST", body: request, timeoutMs: 30_000 });
  if (!res.ok) return await accountFailure(admin, organizationId, res);
  if (media && handle) {
    await admin
      .from("whatsapp_official_accounts")
      .update({ template_media: { ...known, [String(request.name)]: media } })
      .eq("organization_id", organizationId);
  }
  return json({ success: true, id: res.data.id, status: res.data.status, name: request.name });
}

/** Meta wants the sample poster uploaded to the app first; the answer is a handle for the template. */
async function uploadSample(cfg: OfficialConfig, media: OfficialMedia): Promise<string | GraphResult> {
  const appToken = `${cfg.appId}|${cfg.appSecret}`;
  const failed = (message: string): GraphResult => ({ ok: false, status: 0, data: {}, code: 0, message, answered: true });
  const file = await fetch(media.url).catch(() => null);
  if (!file?.ok) return failed("The poster could not be read. Attach it again");
  const bytes = await file.arrayBuffer();
  const q = new URLSearchParams({ file_name: media.name || "poster", file_length: String(bytes.byteLength), file_type: media.type });
  const session = await graph(cfg, `${cfg.appId}/uploads?${q}`, { token: appToken, method: "POST" });
  if (!session.ok || !session.data?.id) return session;
  const res = await fetch(`${GRAPH_URL}/${cfg.version}/${session.data.id}`, {
    method: "POST",
    headers: { Authorization: `OAuth ${appToken}`, file_offset: "0" },
    body: bytes,
  }).catch(() => null);
  const handle = (await res?.json().catch(() => null))?.h;
  return handle ? String(handle) : failed("Meta did not take the poster. Try a smaller JPG or PNG");
}

// ---------------------------------------------------------------------------------- Platform Admin

async function platformStatus(admin: Db, cfg: OfficialConfig) {
  let app: { ok: boolean; text: string } | null = null;
  if (cfg.appId && cfg.appSecret) {
    const res = await graph(cfg, `${cfg.appId}?fields=name`, { token: `${cfg.appId}|${cfg.appSecret}` });
    app = { ok: res.ok, text: res.ok ? String(res.data.name ?? "") : res.message };
  }
  const { data: shops, error } = await admin
    .from("whatsapp_official_accounts")
    .select("organization_id, display_phone_number, verified_name, messaging_limit, quality_rating, status, status_note, connected_at, first_delivered_at, organizations(name)")
    .order("connected_at", { ascending: false })
    .limit(500);
  return json({
    success: true,
    secretSet: Boolean(cfg.appSecret),
    sqlReady: !error,
    app,
    shops: (shops ?? []).map((s: Record<string, unknown> & { organizations?: { name?: string } }) => ({ ...s, organizations: undefined, shop: s.organizations?.name ?? "" })),
  });
}
