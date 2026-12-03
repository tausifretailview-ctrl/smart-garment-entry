import { describe, expect, it, vi } from "vitest";
import type { ShopDayClose } from "@/lib/data/allShopsDayClose";
import { slipRow } from "@/lib/ownerDayCloseMessage";
import {
  AUTO_OWNER_DAY_CLOSE_KEY,
  autoOwnerDayCloseEnabled,
  autoOwnerDayCloseNote,
  sendDayCloseToOwner,
  type AutoOwnerDayCloseDeps,
} from "./autoOwnerDayClose";

const close: ShopDayClose = {
  date: "2026-12-02",
  closed: true,
  closedAt: "2026-12-02T16:21:00.000Z", // 9:51 PM in India
  closedBy: "kanu@gmail.com",
  expected: 7900,
  counted: 7900,
  difference: 0,
  toOwner: 7900,
  toBank: 0,
  keptInDrawer: 0,
  sale: { cash: 7900, card: 0, upi: 599, total: 8499 },
  shortReason: "",
};

type Sender = { organization_id: string; send_provider: string; is_active: boolean; builtin_status: string };

function deps(opts: { ownerPhones: Record<string, string | null>; senders: Sender[]; send?: AutoOwnerDayCloseDeps["invokeSend"] }) {
  const invokeSend = vi.fn(opts.send ?? (async () => ({ data: { success: true }, error: null })));
  const db = {
    from: () => ({
      select: () => ({
        in: (_c: string, ids: string[]) => ({
          order: () => ({
            range: async () => ({ data: opts.senders.filter((s) => ids.includes(s.organization_id)), error: null }),
          }),
        }),
      }),
    }),
  };
  const d: AutoOwnerDayCloseDeps = {
    db,
    readSettingsRow: async (id) => (id in opts.ownerPhones ? { owner_phone: opts.ownerPhones[id] } : null),
    invokeSend,
    errorMessage: async () => "edge failed",
  };
  return { d, invokeSend };
}

const ezzy = (id: string): Sender => ({ organization_id: id, send_provider: "builtin", is_active: true, builtin_status: "connected" });
const input = { shopOrder: ["prcw", "main"], shopName: "PRCW", close, sales: { total: 8499, bills: 2 }, updated: false };

describe("day close sent to the owner by itself", () => {
  it("is off unless Settings → POS switches it on", () => {
    expect(autoOwnerDayCloseEnabled(null)).toBe(false);
    expect(autoOwnerDayCloseEnabled({})).toBe(false);
    expect(autoOwnerDayCloseEnabled({ [AUTO_OWNER_DAY_CLOSE_KEY]: "true" })).toBe(false);
    expect(autoOwnerDayCloseEnabled({ [AUTO_OWNER_DAY_CLOSE_KEY]: true })).toBe(true);
  });

  it("sends this shop's slip from this shop to its own Owner WhatsApp Number", async () => {
    const { d, invokeSend } = deps({ ownerPhones: { prcw: "+91 98200 03259" }, senders: [ezzy("prcw")] });
    const result = await sendDayCloseToOwner(d, input);
    expect(result).toEqual({ status: "sent", ownerLast4: "3259" });
    expect(invokeSend).toHaveBeenCalledTimes(1);
    const body = invokeSend.mock.calls[0][0];
    expect(body).toMatchObject({
      organizationId: "prcw",
      phone: "919820003259",
      messageType: "text",
      templateType: "owner_day_close",
      useWappConnect: true,
    });
    const msg = String(body.message);
    expect(msg.split("\n")[0]).toBe("*Day close · PRCW*");
    expect(msg).toContain("Wed 02 Dec 2026 · amounts in ₹");
    expect(msg).toContain(slipRow("PRCW", "CLOSED 9:51 PM"));
    expect(msg).toContain(slipRow("Sales", "8,499 (2)"));
    expect(msg).toContain(slipRow("To owner", "7,900"));
    expect(msg).toContain("Closed by: kanu");
    expect(msg).not.toContain("kanu@gmail.com");
    expect(msg).not.toContain("ALL SHOPS");
  });

  it("a corrected close says updated", async () => {
    const { d, invokeSend } = deps({ ownerPhones: { prcw: "9820003259" }, senders: [ezzy("prcw")] });
    await sendDayCloseToOwner(d, { ...input, updated: true });
    expect(String(invokeSend.mock.calls[0][0].message).split("\n")[0]).toBe("*Day close updated · PRCW*");
  });

  it("an admin's shop without the number uses the owner's other shop's number", async () => {
    const { d, invokeSend } = deps({ ownerPhones: { prcw: null, main: "9820003259" }, senders: [ezzy("prcw")] });
    expect(await sendDayCloseToOwner(d, input)).toEqual({ status: "sent", ownerLast4: "3259" });
    expect(invokeSend.mock.calls[0][0]).toMatchObject({ organizationId: "prcw", phone: "9820003259" });
  });

  it("no number or no Ezzy ERP WhatsApp: nothing is sent and the note says what to set", async () => {
    const noNumber = deps({ ownerPhones: { prcw: "" }, senders: [ezzy("prcw")] });
    const r1 = await sendDayCloseToOwner(noNumber.d, { ...input, shopOrder: ["prcw"] });
    expect(r1).toEqual({ status: "skipped", reason: "no_owner_number" });
    expect(noNumber.invokeSend).not.toHaveBeenCalled();
    expect(autoOwnerDayCloseNote(r1).text).toContain("Owner WhatsApp Number in Settings → Company Profile");

    const noSender = deps({ ownerPhones: { prcw: "9820003259" }, senders: [] });
    const r2 = await sendDayCloseToOwner(noSender.d, input);
    expect(r2).toEqual({ status: "skipped", reason: "no_ezzy_whatsapp" });
    expect(noSender.invokeSend).not.toHaveBeenCalled();
    expect(autoOwnerDayCloseNote(r2).kind).toBe("warning");
  });

  it("a failed send is reported, never thrown", async () => {
    const failed = deps({
      ownerPhones: { prcw: "9820003259" },
      senders: [ezzy("prcw")],
      send: async () => ({ data: { success: false, error: "No WhatsApp credits left" }, error: null }),
    });
    expect(await sendDayCloseToOwner(failed.d, input)).toEqual({ status: "failed", error: "No WhatsApp credits left" });

    const edge = deps({
      ownerPhones: { prcw: "9820003259" },
      senders: [ezzy("prcw")],
      send: async () => ({ data: null, error: new Error("x") }),
    });
    expect(await sendDayCloseToOwner(edge.d, input)).toEqual({ status: "failed", error: "edge failed" });

    const thrown = deps({
      ownerPhones: { prcw: "9820003259" },
      senders: [ezzy("prcw")],
      send: async () => {
        throw new Error("offline");
      },
    });
    const r = await sendDayCloseToOwner(thrown.d, input);
    expect(r).toEqual({ status: "failed", error: "offline" });
    expect(autoOwnerDayCloseNote(r).text).toBe("Day close not sent to the owner's WhatsApp: offline");
  });
});
