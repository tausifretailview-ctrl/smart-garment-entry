import { afterEach, describe, expect, it } from "vitest";
import {
  POLICY_IDS,
  cityFromAddress,
  cleanPolicyRules,
  customPolicyBlocks,
  parseStorefrontPolicies,
  policyBlocks,
  policyBlocksToText,
  policyPhone,
  serializeStorefrontPolicies,
  standardPolicyBlocks,
  DEFAULT_POLICY_RULES,
  DEFAULT_STOREFRONT_POLICIES,
  storefrontPoliciesShown,
} from "./storefrontPolicies";
import { parseStorefrontPath, setStorefrontCustomDomainSlug, storefrontPolicyPath } from "./storefrontPath";

const facts = {
  shopName: "Ella Noor",
  address: "Shop 12, Hill Road, Bandra West, Mumbai 400050, Maharashtra",
  whatsapp: "919876543210",
  websiteUrl: "https://ellanoor.in",
};

const text = (blocks: ReturnType<typeof standardPolicyBlocks>) => policyBlocksToText(blocks);

describe("storefront policy pages", () => {
  afterEach(() => setStorefrontCustomDomainSlug(null));

  it("every page has standard text with the shop's details", () => {
    for (const id of POLICY_IDS) {
      const t = text(standardPolicyBlocks(id, DEFAULT_POLICY_RULES, facts));
      expect(t.length).toBeGreaterThan(80);
    }
    const contact = text(standardPolicyBlocks("contact", { ...DEFAULT_POLICY_RULES, email: "care@ellanoor.in" }, facts));
    expect(contact).toContain("Ella Noor");
    expect(contact).toContain("Hill Road");
    expect(contact).toContain("+91 98765 43210");
    expect(contact).toContain("care@ellanoor.in");
    expect(text(standardPolicyBlocks("terms", DEFAULT_POLICY_RULES, facts))).toContain("courts of Mumbai");
  });

  it("refund page follows the return rules", () => {
    const seven = text(standardPolicyBlocks("refund", DEFAULT_POLICY_RULES, facts));
    expect(seven).toContain("within 7 days of delivery");
    expect(seven).toContain("within 7 working days");
    const none = text(standardPolicyBlocks("refund", { ...DEFAULT_POLICY_RULES, return_days: 0 }, facts));
    expect(none).toContain("cannot be returned or exchanged");
    const exch = text(standardPolicyBlocks("refund", { ...DEFAULT_POLICY_RULES, return_type: "exchange", return_days: 3 }, facts));
    expect(exch).toContain("store credit within 3 days");
  });

  it("shipping page uses the shop's delivery charge and time", () => {
    const t = text(
      standardPolicyBlocks("shipping", { ...DEFAULT_POLICY_RULES, shipping_charge: "Free delivery all over India.", delivery_time: "4 to 6 working days" }, facts),
    );
    expect(t).toContain("Free delivery all over India.");
    expect(t).toContain("4 to 6 working days");
  });

  it("cleans saved rules and keeps only own pages", () => {
    const rules = cleanPolicyRules({ email: "not an email", return_days: "abc", dispatch_days: "3", return_type: "x" });
    expect(rules.email).toBe("");
    expect(rules.return_days).toBe(7);
    expect(rules.dispatch_days).toBe(3);
    expect(rules.return_type).toBe("refund");
    const saved = serializeStorefrontPolicies({ rules, custom: { ...DEFAULT_STOREFRONT_POLICIES.custom, terms: "  # Hi\n\nOur terms  " } });
    expect(saved.custom).toEqual({ terms: "# Hi\n\nOur terms" });
    const parsed = parseStorefrontPolicies({ storefront_policies: saved });
    expect(parsed.custom.terms).toBe("# Hi\n\nOur terms");
    expect(parsed.custom.privacy).toBe("");
    expect(parseStorefrontPolicies(null)).toEqual(DEFAULT_STOREFRONT_POLICIES);
  });

  it("own text replaces the standard page and round-trips", () => {
    const blocks = customPolicyBlocks("# Returns\nNo returns.\n- Point one\n- Point two\n\nThanks");
    expect(blocks).toEqual([
      { kind: "heading", text: "Returns" },
      { kind: "para", text: "No returns." },
      { kind: "list", items: ["Point one", "Point two"] },
      { kind: "para", text: "Thanks" },
    ]);
    const std = standardPolicyBlocks("privacy", DEFAULT_POLICY_RULES, facts);
    expect(customPolicyBlocks(policyBlocksToText(std))).toEqual(std);
    const policies = { ...DEFAULT_STOREFRONT_POLICIES, custom: { ...DEFAULT_STOREFRONT_POLICIES.custom, refund: "Only exchange." } };
    expect(policyBlocks("refund", policies, facts)).toEqual([{ kind: "para", text: "Only exchange." }]);
  });

  it("pages are on only for Ella Noor until a shop chooses", () => {
    expect(storefrontPoliciesShown(DEFAULT_STOREFRONT_POLICIES, "ella-noor")).toBe(true);
    expect(storefrontPoliciesShown(DEFAULT_STOREFRONT_POLICIES, "ellanoor")).toBe(true);
    expect(storefrontPoliciesShown(DEFAULT_STOREFRONT_POLICIES, "deejay")).toBe(false);
    expect(storefrontPoliciesShown(undefined, "deejay")).toBe(false);
    const on = parseStorefrontPolicies({ storefront_policies: { enabled: true } });
    expect(storefrontPoliciesShown(on, "deejay")).toBe(true);
    const off = parseStorefrontPolicies({ storefront_policies: { enabled: false } });
    expect(storefrontPoliciesShown(off, "ella-noor")).toBe(false);
    expect(serializeStorefrontPolicies({ ...DEFAULT_STOREFRONT_POLICIES, enabled: true }).enabled).toBe(true);
    expect("enabled" in serializeStorefrontPolicies(DEFAULT_STOREFRONT_POLICIES)).toBe(false);
  });

  it("city and phone helpers", () => {
    expect(cityFromAddress(facts.address)).toBe("Mumbai");
    expect(cityFromAddress("")).toBe("");
    expect(policyPhone({ ...DEFAULT_POLICY_RULES, phone: "022 1234" }, facts)).toBe("022 1234");
    expect(policyPhone(DEFAULT_POLICY_RULES, { ...facts, whatsapp: "9876543210" })).toBe("+91 98765 43210");
  });

  it("policy links on store path and custom domain", () => {
    expect(parseStorefrontPath("/ella-noor/store/policy/refund")).toEqual({ orgSlug: "ella-noor", productId: null, policy: "refund" });
    expect(parseStorefrontPath("/ella-noor/store/policy/nope")?.policy).toBeUndefined();
    expect(storefrontPolicyPath("ella-noor", "privacy")).toBe("/ella-noor/store/policy/privacy");
    setStorefrontCustomDomainSlug("ella-noor");
    expect(parseStorefrontPath("/policy/shipping")).toEqual({ orgSlug: "ella-noor", productId: null, policy: "shipping" });
    expect(parseStorefrontPath("/p/abc")?.policy).toBeUndefined();
    expect(storefrontPolicyPath("ella-noor", "contact")).toBe("/policy/contact");
  });
});
