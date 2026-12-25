import { describe, expect, it } from "vitest";
import { pickWaitingBills } from "./whatsappWaitingBills";

const row = (id: string, ref: string | null, at: string, retry: Record<string, string> | null = { message: "Bill", fileUrl: "https://x/p.pdf" }) => ({
  id,
  phone_number: "919800000000",
  reference_id: ref,
  reference_type: "sale",
  created_at: at,
  status: "failed",
  error_message: "Ezzy ERP WhatsApp is not connected.",
  provider_response: retry ? { retry } : null,
});

describe("pickWaitingBills", () => {
  it("keeps the newest failed try per bill and drops bills sent later", () => {
    const failed = [
      row("a1", "s1", "2026-12-18T10:00:00Z"),
      row("a2", "s1", "2026-12-18T11:00:00Z"),
      row("b1", "s2", "2026-12-19T10:00:00Z"),
      row("c1", "s3", "2026-12-20T10:00:00Z"),
    ];
    const sent = [
      { reference_id: "s2", created_at: "2026-12-19T12:00:00Z" }, // sent again later: not waiting
      { reference_id: "s3", created_at: "2026-12-20T09:00:00Z" }, // an earlier send: still waiting
    ];
    expect(pickWaitingBills(failed, sent).map((r) => r.id)).toEqual(["a2", "c1"]);
  });

  it("skips rows with nothing saved to send", () => {
    expect(pickWaitingBills([row("x", "s9", "2026-12-20T10:00:00Z", null), row("y", "s8", "2026-12-20T10:00:00Z", {})], [])).toEqual([]);
  });
});
