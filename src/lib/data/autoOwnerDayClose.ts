/**
 * Settings → POS "Send day close to owner on WhatsApp" (Dec 2026, Patel R Choice: nobody pressed
 * All Shops → "Day close to owner", so the owner got nothing). Off by default.
 *
 * When on, Account Tally → "Close the day" (and "Update day close") sends this shop's day-close
 * slip to the Owner WhatsApp Number of Company Profile, through the shop's Ezzy ERP WhatsApp,
 * like a bill (one message of that shop; logged as template_type "owner_day_close").
 *  - Number: this shop's Company Profile, else one of the owner's other shops (an admin login
 *    can read those; a cashier reads only its own shop, so set the number in every shop).
 *  - Sender: this shop when it is on Ezzy ERP WhatsApp, else (admin) a linked shop on it.
 * It never blocks the close: the result only decides the note shown after it.
 */
import type { ShopDayClose } from "@/lib/data/allShopsDayClose";
import { fetchOwnerDayCloseSetup, type ReadSettingsRow } from "@/lib/data/ownerDayClose";
import { buildOwnerDayCloseMessage } from "@/lib/ownerDayCloseMessage";

export const AUTO_OWNER_DAY_CLOSE_KEY = "day_close_owner_whatsapp";

export function autoOwnerDayCloseEnabled(saleSettings: unknown): boolean {
  return (
    !!saleSettings &&
    typeof saleSettings === "object" &&
    (saleSettings as Record<string, unknown>)[AUTO_OWNER_DAY_CLOSE_KEY] === true
  );
}

export type AutoOwnerDayCloseResult =
  | { status: "sent"; ownerLast4: string }
  | { status: "skipped"; reason: "no_owner_number" | "no_ezzy_whatsapp" }
  | { status: "failed"; error: string };

type InvokeResult = { data: unknown; error: unknown };
export type AutoOwnerDayCloseDeps = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- generated types lack builtin columns
  db: { from: (t: string) => any };
  readSettingsRow: ReadSettingsRow;
  invokeSend: (body: Record<string, unknown>) => Promise<InvokeResult>;
  /** Turns a failed function call into a message (getEdgeFunctionErrorMessage). */
  errorMessage: (error: unknown, data: unknown) => Promise<string>;
};

export type AutoOwnerDayCloseInput = {
  /** This shop first, then the owner's other shops (fetchGroupShops order). */
  shopOrder: readonly string[];
  shopName: string;
  close: ShopDayClose;
  /** Bills of the day as Account Tally counted them (null: use the close's own total only). */
  sales: { total: number; bills: number } | null;
  /** The day was already closed and is being corrected. */
  updated: boolean;
};

export async function sendDayCloseToOwner(
  deps: AutoOwnerDayCloseDeps,
  input: AutoOwnerDayCloseInput,
): Promise<AutoOwnerDayCloseResult> {
  let setup;
  try {
    setup = await fetchOwnerDayCloseSetup(deps.db as never, input.shopOrder, deps.readSettingsRow);
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message : String(e) };
  }
  if (!setup.owner) return { status: "skipped", reason: "no_owner_number" };
  if (!setup.senderShopId) return { status: "skipped", reason: "no_ezzy_whatsapp" };

  const message = buildOwnerDayCloseMessage({
    date: input.close.date,
    shops: [{ name: input.shopName, close: input.close, sales: input.sales }],
    updated: input.updated,
  });
  try {
    const { data, error } = await deps.invokeSend({
      organizationId: setup.senderShopId,
      phone: setup.owner.phone,
      message,
      messageType: "text",
      templateType: "owner_day_close",
      useWappConnect: true,
    });
    if (error) return { status: "failed", error: await deps.errorMessage(error, data) };
    const result = data as { success?: boolean; error?: string } | null;
    if (!result?.success) return { status: "failed", error: result?.error || "Could not send" };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message : String(e) };
  }
  return { status: "sent", ownerLast4: setup.owner.phone.slice(-4) };
}

/** The note shown after the close (null: nothing to say). */
export function autoOwnerDayCloseNote(result: AutoOwnerDayCloseResult): { kind: "success" | "warning"; text: string } {
  switch (result.status) {
    case "sent":
      return { kind: "success", text: `Day close sent to the owner's WhatsApp (…${result.ownerLast4}).` };
    case "skipped":
      return {
        kind: "warning",
        text:
          result.reason === "no_owner_number"
            ? "Day close not sent to the owner: add the Owner WhatsApp Number in Settings → Company Profile of this shop."
            : "Day close not sent to the owner: this shop is not on Ezzy ERP WhatsApp (Settings → WhatsApp).",
      };
    default:
      return { kind: "warning", text: `Day close not sent to the owner's WhatsApp: ${result.error}` };
  }
}
