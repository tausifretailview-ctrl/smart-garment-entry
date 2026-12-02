/**
 * All Shops → "Send day close to owner": where the message goes and which shop sends it.
 *  - To: the Owner WhatsApp Number of Company Profile — this shop's, else the first of the
 *    owner's other shops that has one.
 *  - From: a shop on Ezzy ERP WhatsApp (Settings → WhatsApp, send provider "builtin", turned
 *    on) — this shop when it is, else a linked one of the other shops, else any on it. The
 *    message goes through send-whatsapp like a bill, so it counts as one message of that shop.
 * Read only.
 */
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

export type OwnerPhoneRow = { organization_id: string; owner_phone: string | null };
export type SenderRow = {
  organization_id: string;
  send_provider: string | null;
  is_active: boolean | null;
  builtin_status: string | null;
};

/** Digits of a phone number that WhatsApp can take (10 digits, or with the country code). */
export function ownerPhoneDigits(raw: string | null | undefined): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits : null;
}

export function pickOwnerPhone(
  rows: readonly OwnerPhoneRow[],
  shopOrder: readonly string[],
): { phone: string; shopId: string } | null {
  const byShop = new Map(rows.map((r) => [r.organization_id, ownerPhoneDigits(r.owner_phone)]));
  for (const id of shopOrder) {
    const phone = byShop.get(id);
    if (phone) return { phone, shopId: id };
  }
  return null;
}

const onEzzyWhatsApp = (r: SenderRow) => r.send_provider === "builtin" && r.is_active === true;

/** This shop when it is on Ezzy ERP WhatsApp; else a linked shop; else any shop on it. */
export function pickDayCloseSender(rows: readonly SenderRow[], shopOrder: readonly string[]): string | null {
  const byShop = new Map(rows.filter(onEzzyWhatsApp).map((r) => [r.organization_id, r]));
  const ordered = shopOrder.filter((id) => byShop.has(id));
  if (ordered.length === 0) return null;
  if (ordered[0] === shopOrder[0]) return ordered[0];
  return ordered.find((id) => byShop.get(id)?.builtin_status === "connected") ?? ordered[0];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- generated types lack builtin columns
type Db = { from: (t: string) => any };

export type OwnerDayCloseSetup = {
  /** Owner WhatsApp Number (digits) and the shop whose Company Profile has it. */
  owner: { phone: string; shopId: string } | null;
  /** Shop that sends through its Ezzy ERP WhatsApp; null: none of the shops is on it. */
  senderShopId: string | null;
};

/** A shop's settings row (the shared cache: getOrgSettingsRow). */
export type ReadSettingsRow = (orgId: string) => Promise<{ owner_phone?: string | null } | null>;

/**
 * `shopOrder`: this shop first, then the owner's other shops (useGroupShops order). Company
 * Profiles are read one by one until one has the number (normally the first).
 */
export async function fetchOwnerDayCloseSetup(
  db: Db,
  shopOrder: readonly string[],
  readSettingsRow: ReadSettingsRow,
): Promise<OwnerDayCloseSetup> {
  const findOwner = async () => {
    for (const id of shopOrder) {
      const row = await readSettingsRow(id).catch(() => null);
      const owner = pickOwnerPhone([{ organization_id: id, owner_phone: row?.owner_phone ?? null }], [id]);
      if (owner) return owner;
    }
    return null;
  };
  const [owner, senders] = await Promise.all([
    findOwner(),
    fetchInIdBatches<SenderRow>([...shopOrder], (batch) =>
      db
        .from("whatsapp_api_settings")
        .select("organization_id, send_provider, is_active, builtin_status")
        .in("organization_id", batch)
        .order("organization_id"),
    ).catch(() => [] as SenderRow[]),
  ]);
  return { owner, senderShopId: pickDayCloseSender(senders, shopOrder) };
}
