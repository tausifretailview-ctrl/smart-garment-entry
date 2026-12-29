import { dropOptedOutFromCampaigns } from "./bulkOptOutDrop.ts";

/**
 * Database steps of a bulk WhatsApp send that are the same for both ways of sending: the user's
 * linked number (bulk-whatsapp) and the shop's official WhatsApp API (whatsapp-official).
 */
// deno-lint-ignore no-explicit-any
export type Db = any;

export const MAX_RECIPIENTS = 5000;

export const RANK: Record<string, number> = { pending: 0, sent: 1, delivered: 2, read: 3 };

/** Read by the page (bulkWhatsAppApi scheduledStart) to show "Scheduled". */
export const SCHEDULE_NOTE_PREFIX = "Starts at ";

/** Failures that sending again will not fix (same rule as the page's resend button). */
export const PERMANENT_FAILURE_RE = /not on whatsapp|invalid phone|bad-request|item-not-found|unsubscribed/i;

/** Digits only; 10-digit Indian numbers get 91, a leading trunk 0 is dropped. */
export function normalizePhone(raw: string): string | null {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export async function bulkAccess(admin: Db, userId: string, organizationId: string) {
  const { data: isAdmin } = await admin.rpc("has_org_role", {
    user_id: userId,
    org_id: organizationId,
    required_role: "admin",
  });
  if (isAdmin === true) return { allowed: true, isAdmin: true };
  const { data: member } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!member) return { allowed: false, isAdmin: false };
  // Same rule as the menu: no saved User Rights = full access; otherwise the Bulk WhatsApp tick.
  const { data: perms } = await admin
    .from("user_permissions")
    .select("permissions")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .maybeSingle();
  const p = perms?.permissions as { menu?: Record<string, boolean> } | null | undefined;
  return { allowed: !p || p.menu?.bulk_whatsapp === true, isAdmin: false };
}

/**
 * Phones (of `phones`) in this shop's running or paused campaigns with the same message text and poster
 * name that go out at the same time: both now, or both scheduled within a minute of each other.
 */
export async function activeRecipientsOfSameMessage(
  admin: Db,
  organizationId: string,
  message: string,
  mediaName: string | null,
  phones: string[],
  startAt: string | null,
): Promise<Set<string>> {
  const out = new Set<string>();
  const newStart = startAt ? Date.parse(startAt) : null;
  const sameTime = (note: string | null) => {
    const at = note?.startsWith(SCHEDULE_NOTE_PREFIX) ? Date.parse(note.slice(SCHEDULE_NOTE_PREFIX.length)) : NaN;
    const otherStart = at > Date.now() ? at : null;
    if (newStart === null || otherStart === null) return newStart === otherStart;
    return Math.abs(newStart - otherStart) < 60_000;
  };
  let q = admin
    .from("bulk_whatsapp_campaigns")
    .select("id, status_note")
    .eq("organization_id", organizationId)
    .eq("message", message)
    .in("status", ["running", "paused"])
    .limit(50);
  q = mediaName ? q.eq("media_name", mediaName) : q.is("media_name", null);
  const { data: campaigns } = await q;
  const ids = (campaigns ?? []).filter((c: { status_note: string | null }) => sameTime(c.status_note)).map((c: { id: string }) => c.id);
  if (!ids.length) return out;
  for (let i = 0; i < phones.length; i += 500) {
    const { data } = await admin
      .from("bulk_whatsapp_recipients")
      .select("phone")
      .in("campaign_id", ids)
      .in("status", ["pending", "sent", "delivered", "read"])
      .in("phone", phones.slice(i, i + 500));
    for (const row of data ?? []) out.add(row.phone as string);
  }
  return out;
}

export async function setCampaignStatus(admin: Db, campaignId: string, status: string, note: string | null) {
  const update: Record<string, unknown> = { status, status_note: note, updated_at: new Date().toISOString() };
  if (status === "completed" || status === "stopped" || status === "failed") {
    update.completed_at = new Date().toISOString();
  }
  await admin.from("bulk_whatsapp_campaigns").update(update).eq("id", campaignId);
  if (status === "stopped" || status === "failed") {
    await admin
      .from("bulk_whatsapp_recipients")
      .update({ status: "skipped", error: status === "stopped" ? "Stopped" : note })
      .eq("campaign_id", campaignId)
      .eq("status", "pending");
  }
  await admin.rpc("refresh_bulk_whatsapp_counts", { p_campaign_id: campaignId });
}

export const MEDIA_LABEL: Record<string, string> = {
  image: "📷 Photo",
  video: "🎥 Video",
  audio: "🎤 Voice message",
  document: "📄 Document",
  sticker: "Sticker",
  location: "📍 Location",
  contact: "👤 Contact",
};

/** Unsubscribes (or subscribes again) a number from these shops' bulk messages. */
export async function setOptOut(admin: Db, orgIds: string[], phone: string, unsubscribe: boolean, source: string) {
  if (!orgIds.length) return null;
  const { error } = unsubscribe
    ? await admin
        .from("bulk_whatsapp_optouts")
        .upsert(orgIds.map((organization_id) => ({ organization_id, phone, source })), {
          onConflict: "organization_id,phone",
          ignoreDuplicates: true,
        })
    : await admin.from("bulk_whatsapp_optouts").delete().eq("phone", phone).in("organization_id", orgIds);
  // Campaigns already queued or scheduled still hold the number: drop it there too.
  if (!error && unsubscribe) await dropOptedOutFromCampaigns(admin, orgIds, phone);
  return error;
}

/** A customer's reply means the chat was opened: bulk messages sent to them before it count as read. */
export async function markRepliedAsRead(
  admin: Db,
  from: { userId: string } | { officialOrgId: string },
  phone: string,
  at: string,
) {
  const q = admin
    .from("bulk_whatsapp_recipients")
    .select("id, campaign_id, delivered_at, bulk_whatsapp_campaigns!inner(user_id)")
    .eq("phone", phone)
    .in("status", ["sent", "delivered"])
    .lte("sent_at", at)
    .limit(200);
  // Meta's message ids start with "wamid.": a reply on the official number is about those messages only.
  const { data, error } = await ("userId" in from
    ? q.eq("bulk_whatsapp_campaigns.user_id", from.userId)
    : q.eq("organization_id", from.officialOrgId).like("wa_message_id", "wamid.%"));
  const rows = (data ?? []) as { id: string; campaign_id: string; delivered_at: string | null }[];
  if (error || !rows.length) return;
  const ids = rows.map((r) => r.id);
  const noDelivery = rows.filter((r) => !r.delivered_at).map((r) => r.id);
  if (noDelivery.length) await admin.from("bulk_whatsapp_recipients").update({ delivered_at: at }).in("id", noDelivery);
  await admin
    .from("bulk_whatsapp_recipients")
    .update({ status: "read", read_at: at })
    .in("id", ids)
    .in("status", ["sent", "delivered"]);
  for (const id of new Set(rows.map((r) => r.campaign_id))) {
    await admin.rpc("refresh_bulk_whatsapp_counts", { p_campaign_id: id });
  }
}

/** "Send later" time from the page: null = now. */
export function readStartAt(raw: unknown): { startAt: string | null } | { error: string } {
  if (!raw) return { startAt: null };
  const at = Date.parse(String(raw));
  if (!Number.isFinite(at)) return { error: "Invalid start time" };
  if (at - Date.now() > 14 * 24 * 60 * 60 * 1000) return { error: "Schedule at most 14 days ahead" };
  return { startAt: at > Date.now() + 60_000 ? new Date(at).toISOString() : null };
}

export interface BulkRecipientInput {
  phone: string;
  name: string | null;
}

/** The numbers a new campaign really goes to: valid, once each, not unsubscribed, not already getting it. */
export async function prepareRecipients(
  admin: Db,
  organizationId: string,
  rawList: unknown,
  same: { message: string; mediaName: string | null; startAt: string | null },
): Promise<{ recipients: BulkRecipientInput[]; unsubscribed: number; alreadySent: number } | { error: string }> {
  const seen = new Set<string>();
  let recipients: BulkRecipientInput[] = [];
  for (const r of (Array.isArray(rawList) ? rawList : []) as Record<string, unknown>[]) {
    const phone = normalizePhone(String(r?.phone ?? ""));
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    const n = r?.name ? String(r.name).trim().slice(0, 80) : null;
    recipients.push({ phone, name: n || null });
  }
  if (!recipients.length) return { error: "Add at least one valid number" };
  if (recipients.length > MAX_RECIPIENTS) return { error: `At most ${MAX_RECIPIENTS} numbers per send` };

  // Customers who replied STOP to this shop are never sent bulk messages.
  const optedOut = new Set<string>();
  for (let i = 0; i < recipients.length; i += 500) {
    const { data } = await admin
      .from("bulk_whatsapp_optouts")
      .select("phone")
      .eq("organization_id", organizationId)
      .in("phone", recipients.slice(i, i + 500).map((r) => r.phone));
    for (const row of data ?? []) optedOut.add(row.phone);
  }
  if (optedOut.size) {
    recipients = recipients.filter((r) => !optedOut.has(r.phone));
    if (!recipients.length) return { error: "All these numbers have unsubscribed (replied STOP)" };
  }

  // The same message started again while it is still sending (double tap, or Send pressed again) must not
  // reach a number twice: numbers already in a running or paused campaign with this exact message are left out.
  // Once that campaign is completed or stopped the same message can be sent again (e.g. test sends).
  // Scheduling the same message for another time (morning and evening) is allowed.
  const repeated = await activeRecipientsOfSameMessage(
    admin, organizationId, same.message, same.mediaName, recipients.map((r) => r.phone), same.startAt,
  );
  if (repeated.size) {
    recipients = recipients.filter((r) => !repeated.has(r.phone));
    if (!recipients.length) {
      return { error: "This same message is still sending to these numbers. Wait for it to finish, or stop it in Reports, then send again." };
    }
  }
  return { recipients, unsubscribed: optedOut.size, alreadySent: repeated.size };
}

/** Saves a campaign as running, with one row per number. */
export async function saveCampaign(
  admin: Db,
  campaign: Record<string, unknown>,
  recipients: BulkRecipientInput[],
): Promise<{ campaignId: string; idByPos: Map<number, string> } | { error: string }> {
  const { data, error: cErr } = await admin
    .from("bulk_whatsapp_campaigns")
    .insert({ ...campaign, status: "running", total_count: recipients.length })
    .select("id")
    .single();
  if (cErr || !data) return { error: cErr?.message ?? "Could not save the campaign" };
  const campaignId = data.id as string;
  const rows = recipients.map((r, i) => ({
    campaign_id: campaignId,
    organization_id: campaign.organization_id,
    position: i + 1,
    phone: r.phone,
    name: r.name,
  }));
  const idByPos = new Map<number, string>();
  for (let i = 0; i < rows.length; i += 500) {
    const { data: ids, error } = await admin.from("bulk_whatsapp_recipients").insert(rows.slice(i, i + 500)).select("id, position");
    if (error) {
      await setCampaignStatus(admin, campaignId, "failed", error.message);
      return { error: error.message };
    }
    for (const r of ids ?? []) idByPos.set(r.position, r.id);
  }
  return { campaignId, idByPos };
}

/**
 * Adds one message to the shop's Inbox chat of this user and number. The customer's own message opens
 * a chat; one typed on the shop's phone (fromMe) is added only to a chat that exists. Returns an error text.
 */
export async function storeChatMessage(
  admin: Db,
  msg: {
    organizationId: string;
    userId: string;
    phone: string;
    name: string | null;
    fromMe: boolean;
    text: string;
    mediaType: string | null;
    messageId: string | null;
    at: string;
  },
): Promise<string | null> {
  const find = () =>
    admin
      .from("bulk_whatsapp_chats")
      .select("id, unread_count, name")
      .eq("organization_id", msg.organizationId)
      .eq("user_id", msg.userId)
      .eq("phone", msg.phone)
      .maybeSingle();
  const found = await find();
  if (found.error) return found.error.message;
  let chat = found.data;
  if (!chat) {
    if (msg.fromMe) return null;
    const created = await admin
      .from("bulk_whatsapp_chats")
      .insert({ organization_id: msg.organizationId, user_id: msg.userId, phone: msg.phone, name: msg.name, last_message_at: msg.at })
      .select("id, unread_count, name")
      .single();
    // Two messages at once: the other one made the chat.
    chat = created.data ?? (await find()).data;
    if (!chat) return created.error?.message ?? "Could not save the chat";
  }
  const { error: insertError } = await admin.from("bulk_whatsapp_messages").insert({
    chat_id: chat.id,
    organization_id: msg.organizationId,
    user_id: msg.userId,
    direction: msg.fromMe ? "out" : "in",
    body: msg.text,
    media_type: msg.mediaType,
    wa_message_id: msg.messageId,
    status: msg.fromMe ? "sent" : "received",
    created_at: msg.at,
  });
  // 23505: the same message reported twice.
  if (insertError) return insertError.code === "23505" ? null : insertError.message;
  await admin
    .from("bulk_whatsapp_chats")
    .update({
      last_message_at: msg.at,
      last_message_preview: (msg.text || (msg.mediaType ? MEDIA_LABEL[msg.mediaType] : "") || "Message").slice(0, 200),
      last_direction: msg.fromMe ? "out" : "in",
      unread_count: msg.fromMe ? 0 : (chat.unread_count ?? 0) + 1,
      ...(!chat.name && msg.name ? { name: msg.name } : {}),
    })
    .eq("id", chat.id);
  return null;
}
