import {
  type Db,
  MAX_RECIPIENTS,
  prepareRecipients,
  readStartAt,
  saveCampaign,
  SCHEDULE_NOTE_PREFIX,
  setCampaignStatus,
} from "./bulkWhatsAppDb.ts";
import {
  buildTemplateMessage,
  campaignParams,
  cleanParam,
  dailyLimitNote,
  fillTemplate,
  GRAPH_URL,
  messagingLimit,
  META_API_VERSION,
  officialMediaProblem,
  type OfficialMedia,
  type OfficialTemplate,
  readMetaError,
  readMetaTemplate,
} from "./officialWhatsApp.ts";

/**
 * Official WhatsApp API sending (Meta Cloud API). A campaign is the usual bulk_whatsapp_campaigns row
 * plus one in whatsapp_official_campaigns; pg_cron wakes the sender every minute (dispatch_official_bulk).
 * A number is claimed before it is sent, and a send without an answer is closed as failed, never repeated.
 */
export interface OfficialConfig {
  appId: string;
  configId: string;
  appSecret: string;
  verifyToken: string;
  version: string;
  /** Shops see the option. Off: only the test shops and platform admins do. */
  live: boolean;
  testOrgIds: string[];
}

export const OFFICIAL_SETTING_KEY = "official_whatsapp";

export async function loadOfficialConfig(admin: Db): Promise<OfficialConfig> {
  const { data } = await admin.from("platform_settings").select("setting_value").eq("setting_key", OFFICIAL_SETTING_KEY).maybeSingle();
  const v = (data?.setting_value ?? {}) as Record<string, unknown>;
  const text = (key: string) => String(v[key] ?? "").trim();
  return {
    appId: text("app_id"),
    configId: text("config_id"),
    appSecret: (Deno.env.get("META_APP_SECRET") ?? "").trim(),
    verifyToken: text("verify_token"),
    version: /^v\d+\.\d+$/.test(text("version")) ? text("version") : META_API_VERSION,
    live: v.live === true,
    testOrgIds: Array.isArray(v.test_org_ids) ? v.test_org_ids.map(String) : [],
  };
}

export interface GraphResult {
  ok: boolean;
  status: number;
  // deno-lint-ignore no-explicit-any
  data: any;
  code: number;
  message: string;
  /** False: no answer, so nobody knows whether Meta did it. */
  answered: boolean;
}

export async function graph(
  cfg: Pick<OfficialConfig, "version">,
  path: string,
  opts: { token?: string; method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<GraphResult> {
  try {
    const res = await fetch(`${GRAPH_URL}/${cfg.version}/${path}`, {
      method: opts.method ?? "GET",
      headers: {
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    });
    const data = await res.json().catch(() => null);
    const err = data?.error;
    return {
      ok: res.ok && !err && data !== null,
      status: res.status,
      data: data ?? {},
      code: Number(err?.code) || 0,
      message: String(err?.error_user_msg ?? err?.error_data?.details ?? err?.message ?? (data ? "" : "Meta did not answer")),
      answered: data !== null,
    };
  } catch (e) {
    return { ok: false, status: 0, data: {}, code: 0, message: `Meta did not answer (${(e as Error).name})`, answered: false };
  }
}

export interface OfficialAccount {
  organization_id: string;
  waba_id: string;
  phone_number_id: string;
  display_phone_number: string | null;
  verified_name: string | null;
  messaging_limit: string | null;
  status: string;
  status_note: string | null;
  connected_by: string | null;
  on_business_app: boolean;
  template_media: Record<string, OfficialMedia> | null;
  quality_rating: string | null;
  token_expires_at: string | null;
  first_delivered_at: string | null;
  checked_at: string | null;
  connected_at: string;
}

/** The shop's connected account and key; null = not connected (or the SQL is not run yet). */
export async function loadOfficialAccount(admin: Db, organizationId: string): Promise<{ account: OfficialAccount; token: string } | null> {
  const [{ data: account }, { data: secret }] = await Promise.all([
    admin.from("whatsapp_official_accounts").select("*").eq("organization_id", organizationId).maybeSingle(),
    admin.from("whatsapp_official_secrets").select("access_token").eq("organization_id", organizationId).maybeSingle(),
  ]);
  if (!account || account.status !== "connected" || !secret?.access_token) return null;
  return { account, token: secret.access_token };
}

const PHONE_FIELDS =
  "id,display_phone_number,verified_name,quality_rating,platform_type,is_on_biz_app,status,whatsapp_business_manager_messaging_limit";

/** The number as Meta sees it now, in our columns. */
// deno-lint-ignore no-explicit-any
export function accountColumns(phone: any): Record<string, unknown> {
  return {
    display_phone_number: phone.display_phone_number ?? null,
    verified_name: phone.verified_name ?? null,
    quality_rating: phone.quality_rating ?? null,
    messaging_limit: phone.whatsapp_business_manager_messaging_limit ?? null,
    on_business_app: phone.is_on_biz_app === true,
    checked_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export const phonesOfAccount = (cfg: OfficialConfig, wabaId: string, token: string) =>
  graph(cfg, `${wabaId}/phone_numbers?fields=${PHONE_FIELDS}&limit=50`, { token });

/** Reads name, quality and daily limit again when older than `maxAgeMs`. Meta's own "key ended" disconnects. */
export async function refreshOfficialAccount(
  admin: Db,
  cfg: OfficialConfig,
  linked: { account: OfficialAccount; token: string },
  maxAgeMs: number,
): Promise<OfficialAccount> {
  const { account, token } = linked;
  if (account.checked_at && Date.now() - Date.parse(account.checked_at) < maxAgeMs) return account;
  const res = await graph(cfg, `${account.phone_number_id}?fields=${PHONE_FIELDS}`, { token });
  if (res.ok) {
    const columns = accountColumns(res.data);
    await admin.from("whatsapp_official_accounts").update(columns).eq("organization_id", account.organization_id);
    return { ...account, ...columns } as OfficialAccount;
  }
  if (res.code === 190) {
    const note = "Meta says the connection has ended. Connect again";
    await markDisconnected(admin, account.organization_id, note);
    return { ...account, status: "disconnected", status_note: note };
  }
  return account;
}

export const NOT_CONNECTED = "Connect the official WhatsApp API first";

export async function markDisconnected(admin: Db, organizationId: string, note: string) {
  await admin
    .from("whatsapp_official_accounts")
    .update({ status: "disconnected", status_note: note, updated_at: new Date().toISOString() })
    .eq("organization_id", organizationId);
}

const TEMPLATE_FIELDS = "id,name,language,category,status,rejected_reason,components,parameter_format";

export async function listTemplates(
  cfg: OfficialConfig,
  wabaId: string,
  token: string,
  name?: string,
): Promise<{ templates: OfficialTemplate[] } | { error: GraphResult }> {
  const out: OfficialTemplate[] = [];
  let after = "";
  // Meta keeps at most 250 templates on a new account; 5 pages of 100 cover more than that.
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({ fields: TEMPLATE_FIELDS, limit: "100" });
    if (name) q.set("name", name);
    if (after) q.set("after", after);
    const res = await graph(cfg, `${wabaId}/message_templates?${q}`, { token });
    if (!res.ok) return { error: res };
    out.push(...((res.data.data ?? []) as Record<string, unknown>[]).map(readMetaTemplate));
    after = res.data.paging?.next ? String(res.data.paging.cursors?.after ?? "") : "";
    if (!after) break;
  }
  return { templates: out };
}

/** The page's poster link must be a file of this shop in our own bucket. */
export function ownMediaProblem(organizationId: string, url: string): string | null {
  const base = `${(Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "")}/storage/v1/object/public/bulk-whatsapp-media/${organizationId}/`;
  return url.startsWith(base) && !url.includes("..") ? null : "Attach the poster again";
}

export function readMedia(raw: unknown): OfficialMedia | null {
  const m = (raw ?? {}) as Record<string, unknown>;
  if (!m.url) return null;
  return { url: String(m.url), type: String(m.type ?? ""), name: m.name ? String(m.name).slice(0, 120) : null };
}

export interface CreateResult {
  status: number;
  body: Record<string, unknown>;
}

/** New official campaign. `send` = the page's choices, or an earlier campaign's for "Send again to failed". */
export async function createOfficialCampaign(
  admin: Db,
  cfg: OfficialConfig,
  who: { organizationId: string; userId: string },
  send: {
    name: unknown;
    templateName: unknown;
    language: unknown;
    values: unknown;
    media: OfficialMedia | null;
    recipients: unknown;
    startAt?: unknown;
  },
): Promise<CreateResult> {
  const fail = (error: string, status = 400): CreateResult => ({ status, body: { error } });
  const { organizationId, userId } = who;
  if (Array.isArray(send.recipients) && send.recipients.length > MAX_RECIPIENTS * 2) {
    return fail(`At most ${MAX_RECIPIENTS} numbers per send`);
  }
  const start = readStartAt(send.startAt);
  if ("error" in start) return fail(start.error);
  const { startAt } = start;

  const linked = await loadOfficialAccount(admin, organizationId);
  if (!linked) return fail(NOT_CONNECTED);
  const { account, token } = linked;

  // Read again from Meta: approved a minute ago is not approved now, and its text decides what is asked.
  const listed = await listTemplates(cfg, account.waba_id, token, String(send.templateName ?? ""));
  if ("error" in listed) return fail(readMetaError(listed.error.code, listed.error.message, listed.error.status).text, 502);
  const template = listed.templates.find((t) => t.name === send.templateName && t.language === send.language);
  if (!template) return fail("This template is not in your WhatsApp account any more");
  if (template.status !== "APPROVED") return fail("Meta has not approved this template yet");
  if (template.unsupported) return fail(template.unsupported);

  const values: Record<string, string> = {};
  for (const key of campaignParams(template)) {
    values[key] = cleanParam((send.values as Record<string, unknown> | null)?.[key]);
    if (!values[key]) return fail(`Fill in {${key}}`);
  }
  const needsMedia = template.headerType !== "NONE" && template.headerType !== "TEXT";
  const media = needsMedia ? send.media : null;
  if (needsMedia) {
    if (!media) return fail("Attach the poster for this offer");
    const problem = ownMediaProblem(organizationId, media.url) ?? officialMediaProblem(template.headerType, media.type);
    if (problem) return fail(problem);
  }

  const message = fillTemplate(template, values);
  const mediaName = media?.name ?? null;
  const prepared = await prepareRecipients(admin, organizationId, send.recipients, { message, mediaName, startAt });
  if ("error" in prepared) return fail(prepared.error);

  const saved = await saveCampaign(
    admin,
    {
      organization_id: organizationId,
      user_id: userId,
      name: String(send.name ?? "").trim().slice(0, 120) || template.name,
      message,
      media_url: media?.url ?? null,
      media_type: media?.type ?? null,
      media_name: mediaName,
      sender_number: String(account.display_phone_number ?? "").replace(/\D/g, "") || null,
      status_note: startAt ? `${SCHEDULE_NOTE_PREFIX}${startAt}` : null,
    },
    prepared.recipients,
  );
  if ("error" in saved) return fail(saved.error, 500);

  // The sender looks only at this row, so it is written last.
  const { error } = await admin.from("whatsapp_official_campaigns").insert({
    campaign_id: saved.campaignId,
    organization_id: organizationId,
    template,
    params: values,
    next_run_at: startAt ?? new Date().toISOString(),
  });
  if (error) {
    await setCampaignStatus(admin, saved.campaignId, "failed", error.message);
    return fail(error.message, 500);
  }
  if (media) {
    await admin
      .from("whatsapp_official_accounts")
      .update({ template_media: { ...(account.template_media ?? {}), [template.name]: media } })
      .eq("organization_id", organizationId);
  }
  return {
    status: 200,
    body: {
      success: true,
      campaignId: saved.campaignId,
      total: prepared.recipients.length,
      unsubscribed: prepared.unsubscribed,
      alreadySent: prepared.alreadySent,
      startAt,
    },
  };
}

/** The official half of a campaign; null for one sent by a linked number (or before the SQL is run). */
export async function officialCampaign(admin: Db, campaignId: string) {
  const { data } = await admin
    .from("whatsapp_official_campaigns")
    .select("campaign_id, organization_id, template, params, next_run_at")
    .eq("campaign_id", campaignId)
    .maybeSingle();
  return data as {
    campaign_id: string;
    organization_id: string;
    template: OfficialTemplate;
    params: Record<string, string>;
    next_run_at: string | null;
  } | null;
}

/** Pauses with a reason the shop can act on; a campaign the user stopped meanwhile stays stopped. */
export async function pauseOfficialCampaign(admin: Db, campaignId: string, note: string) {
  await admin
    .from("bulk_whatsapp_campaigns")
    .update({ status: "paused", status_note: note.slice(0, 300), updated_at: new Date().toISOString() })
    .eq("id", campaignId)
    .eq("status", "running");
}

const BATCH = 40;
const PARALLEL = 8;
/** Per run, so one run stays inside an edge function's CPU time. The next run is a minute away. */
const MAX_PER_RUN = 400;
const MAX_ATTEMPTS = 4;
const MINUTE = 60_000;

type Outcome = { id: string; outcome: "sent" | "failed" | "retry" | "release"; message_id?: string; error?: string };
type Claimed = { id: string; phone: string; name: string | null; attempts: number };

/** Sends the next part of one campaign. Safe to call at any time: only one sender per shop gets the claim. */
export async function runOfficialCampaign(admin: Db, cfg: OfficialConfig, campaignId: string, deadline: number): Promise<number> {
  const { data: claimed, error: claimError } = await admin.rpc("official_bulk_claim_campaign", {
    p_campaign_id: campaignId,
    p_lease_seconds: 180,
  });
  if (claimError || claimed !== true) return 0;
  let nextRunAt: string | null = new Date().toISOString();
  let sent = 0;
  try {
    const [{ data: campaign }, job] = await Promise.all([
      admin
        .from("bulk_whatsapp_campaigns")
        .select("id, organization_id, media_url, media_type, media_name, status_note, organizations(is_suspended)")
        .eq("id", campaignId)
        .single(),
      officialCampaign(admin, campaignId),
    ]);
    if (!campaign || !job) return 0;
    const organizationId = campaign.organization_id as string;
    if (campaign.organizations?.is_suspended) {
      await pauseOfficialCampaign(admin, campaignId, "This account is suspended. Please contact Ezzy ERP.");
      return 0;
    }
    const linked = await loadOfficialAccount(admin, organizationId);
    if (!linked) {
      await pauseOfficialCampaign(admin, campaignId, `${NOT_CONNECTED}, then Resume`);
      return 0;
    }
    const { token } = linked;
    // The daily limit grows with good sending, so it is read again a few times a day.
    const account = await refreshOfficialAccount(admin, cfg, linked, 3 * 60 * MINUTE);
    const media: OfficialMedia | null = campaign.media_url
      ? { url: campaign.media_url, type: campaign.media_type ?? "", name: campaign.media_name }
      : null;
    const limit = messagingLimit(account.messaging_limit);
    // "Starts at ..." or the daily limit note is over now.
    if (campaign.status_note) {
      await admin.from("bulk_whatsapp_campaigns").update({ status_note: null }).eq("id", campaignId).eq("status", "running");
    }

    while (sent < MAX_PER_RUN && Date.now() < deadline) {
      const { data: now } = await admin.from("bulk_whatsapp_campaigns").select("status").eq("id", campaignId).maybeSingle();
      if (now?.status !== "running") {
        if (now?.status !== "paused") nextRunAt = null;
        return sent;
      }
      let size = BATCH;
      if (limit !== null) {
        const { data: usage, error } = await admin.rpc("official_bulk_day_usage", { p_organization_id: organizationId });
        if (error) throw new Error(error.message);
        const { used = 0, frees_at = null } = usage?.[0] ?? {};
        if (used >= limit) {
          // Room opens one customer at a time; wait a little so they go out in groups.
          const at = Math.max(Date.parse(frees_at ?? "") || 0, Date.now()) + 15 * MINUTE;
          nextRunAt = new Date(at).toISOString();
          await admin
            .from("bulk_whatsapp_campaigns")
            .update({ status_note: dailyLimitNote(limit, nextRunAt) })
            .eq("id", campaignId)
            .eq("status", "running");
          return sent;
        }
        size = Math.min(BATCH, limit - used);
      }
      const { data: batch, error } = await admin.rpc("official_bulk_claim_recipients", { p_campaign_id: campaignId, p_limit: size });
      if (error) throw new Error(error.message);
      if (!batch?.length) {
        const { count } = await admin
          .from("bulk_whatsapp_recipients")
          .select("id", { count: "exact", head: true })
          .eq("campaign_id", campaignId)
          .eq("status", "pending");
        if (count) {
          // Claimed by a sender that stopped half way: closed after 10 minutes.
          nextRunAt = new Date(Date.now() + 5 * MINUTE).toISOString();
        } else {
          nextRunAt = null;
          await setCampaignStatus(admin, campaignId, "completed", null);
        }
        return sent;
      }

      const results: Outcome[] = [];
      const state = { stopNote: "", disconnected: false, busy: false };
      for (let i = 0; i < batch.length; i += PARALLEL) {
        const group = (batch as Claimed[]).slice(i, i + PARALLEL);
        if (state.stopNote || state.busy) {
          results.push(...group.map((r) => ({ id: r.id, outcome: "release" as const })));
          continue;
        }
        const answers = await Promise.all(
          group.map((r) =>
            graph(cfg, `${account.phone_number_id}/messages`, {
              token,
              method: "POST",
              timeoutMs: 15_000,
              body: buildTemplateMessage({ to: r.phone, template: job.template, values: job.params, customerName: r.name, media, ref: r.id }),
            }),
          ),
        );
        answers.forEach((a, n) => {
          const r = group[n];
          const messageId = a.data?.messages?.[0]?.id;
          if (a.ok && messageId) return results.push({ id: r.id, outcome: "sent", message_id: String(messageId) });
          if (!a.answered) {
            return results.push({ id: r.id, outcome: "failed", error: "No answer from Meta. Not sent again, so nobody gets it twice" });
          }
          const e = readMetaError(a.code, a.message, a.status);
          if (e.kind === "stop") {
            state.stopNote = e.text;
            state.disconnected = a.code === 190;
            return results.push({ id: r.id, outcome: "release" });
          }
          if (e.kind === "retry") {
            state.busy = true;
            return results.push(
              r.attempts + 1 >= MAX_ATTEMPTS
                ? { id: r.id, outcome: "failed", error: "Meta was busy each time. Send again later" }
                : { id: r.id, outcome: "retry" },
            );
          }
          results.push({ id: r.id, outcome: "failed", error: e.text });
        });
        if (answers.every((a) => !a.answered)) state.stopNote = "Meta is not answering. Resume after some time";
      }
      sent += results.filter((r) => r.outcome === "sent").length;
      const { error: saveError } = await admin.rpc("official_bulk_save_results", { p_campaign_id: campaignId, p_results: results });
      if (saveError) throw new Error(saveError.message);
      if (state.stopNote) {
        if (state.disconnected) await markDisconnected(admin, organizationId, "Meta says the connection has ended. Connect again");
        await pauseOfficialCampaign(admin, campaignId, state.stopNote);
        return sent;
      }
      if (state.busy) {
        nextRunAt = new Date(Date.now() + 3 * MINUTE).toISOString();
        return sent;
      }
    }
    return sent;
  } catch (e) {
    console.error("[official bulk] run failed:", campaignId, (e as Error).message);
    nextRunAt = new Date(Date.now() + 5 * MINUTE).toISOString();
    return sent;
  } finally {
    await admin
      .from("whatsapp_official_campaigns")
      .update({ lease_until: null, next_run_at: nextRunAt })
      .eq("campaign_id", campaignId);
  }
}

/** Runs what is due: one campaign per shop, a few shops side by side. */
export async function runDueOfficialCampaigns(admin: Db, cfg: OfficialConfig): Promise<number> {
  const deadline = Date.now() + 50_000;
  const { data, error } = await admin
    .from("whatsapp_official_campaigns")
    .select("campaign_id, organization_id, bulk_whatsapp_campaigns!inner(status)")
    .eq("bulk_whatsapp_campaigns.status", "running")
    .lte("next_run_at", new Date().toISOString())
    .order("next_run_at", { ascending: true })
    .limit(50);
  if (error) throw new Error(error.message);
  const firstPerShop = new Map<string, string>();
  for (const r of data ?? []) if (!firstPerShop.has(r.organization_id)) firstPerShop.set(r.organization_id, r.campaign_id);
  const ids = [...firstPerShop.values()].slice(0, 5);
  const sent = await Promise.all(ids.map((id) => runOfficialCampaign(admin, cfg, id, deadline)));
  return sent.reduce((a, b) => a + b, 0);
}

/** Free text to a customer who wrote in the last 24 hours. */
export async function sendOfficialText(cfg: OfficialConfig, linked: { account: OfficialAccount; token: string }, phone: string, text: string) {
  const res = await graph(cfg, `${linked.account.phone_number_id}/messages`, {
    token: linked.token,
    method: "POST",
    body: { messaging_product: "whatsapp", recipient_type: "individual", to: phone, type: "text", text: { body: text, preview_url: true } },
  });
  const messageId = res.data?.messages?.[0]?.id;
  if (res.ok && messageId) return { messageId: String(messageId) };
  return { error: res.answered ? readMetaError(res.code, res.message, res.status).text : "Meta did not answer. Check the chat before you send again" };
}
