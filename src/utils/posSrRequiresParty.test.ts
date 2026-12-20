import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hasUsableMobile, isPosSrPartyRequired, posSrNeedsParty } from "@/utils/posSrRequiresParty";

const ON = { pos_sr_require_party: true };

describe("POS S/R needs customer, mobile or bill no.: rules", () => {
  it("is off unless switched on (walk-in S/R works as before)", () => {
    expect(isPosSrPartyRequired(undefined)).toBe(false);
    expect(isPosSrPartyRequired({})).toBe(false);
    expect(posSrNeedsParty({}, {})).toBe(false);
    expect(posSrNeedsParty(undefined, { customerName: "Walk-in Customer" })).toBe(false);
  });

  it("blocks a walk-in return with nothing given when on", () => {
    expect(posSrNeedsParty(ON, {})).toBe(true);
    expect(posSrNeedsParty(ON, { customerName: "Walk-in Customer", customerPhone: "98765" })).toBe(true);
    expect(posSrNeedsParty(ON, { customerName: "  " })).toBe(true);
  });

  it("any one of customer, name, mobile or looked-up bill is enough", () => {
    expect(posSrNeedsParty(ON, { customerId: "c1" })).toBe(false);
    expect(posSrNeedsParty(ON, { customerName: "Ramesh" })).toBe(false);
    expect(posSrNeedsParty(ON, { customerPhone: "9876543210" })).toBe(false);
    expect(posSrNeedsParty(ON, { customerPhone: "+971 50 123 4567" })).toBe(false);
    expect(posSrNeedsParty(ON, { originalSaleId: "s1" })).toBe(false);
  });

  it("needs a full mobile", () => {
    expect(hasUsableMobile("12345")).toBe(false);
    expect(hasUsableMobile("+91 98765 43210")).toBe(true);
  });
});

describe("POS S/R window wiring", () => {
  const dialog = readFileSync(join(process.cwd(), "src/components/FloatingSaleReturn.tsx"), "utf8");
  const pos = readFileSync(join(process.cwd(), "src/pages/POSSales.tsx"), "utf8");
  const form = readFileSync(join(process.cwd(), "src/components/settings/PosSettingsForm.tsx"), "utf8");

  it("is a POS setting, off by default", () => {
    expect(form).toContain('id="pos_sr_require_party"');
    expect(form).toContain("checked={sale.pos_sr_require_party === true}");
  });

  it("checks before the return is written, and only for item returns (CN redeem untouched)", () => {
    const save = dialog.slice(dialog.indexOf("const handleSaveReturnInner"));
    const check = save.indexOf("posSrNeedsParty(");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(save.indexOf(".insert({ ...returnHeader"));
    expect(save.slice(check - 80, check)).toContain("returnItems.length > 0");
    expect(save).toContain("originalSaleId: billSaleId");
  });

  it("passes the POS bill's mobile on every POS layout", () => {
    expect(pos.match(/customerPhone=\{customerPhone \|\| undefined\}/g)?.length).toBe(3);
  });

  it("keeps the protected S/R paths: walk-in exchange still saves unlinked for linking at bill save", () => {
    expect(dialog).toContain("linked_sale_id: null,");
    expect(dialog).toContain('refundType === "exchange" ? "adjusted"');
    expect(pos).toContain("sameBillExchangeReturnIdsRef.current = [...sameBillExchangeReturnIdsRef.current, saleReturnId];");
  });
});
