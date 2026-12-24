/**
 * Website policy pages: Privacy, Terms, Refund & cancellation, Shipping & delivery, Contact us.
 *
 * Payment gateways (Razorpay, PhonePe) check that a shop website has these pages, each at its own
 * link, before they switch on payments. Every published store gets them with standard text built
 * from the shop's name, address and phone. The shop can change the rules (return days, delivery
 * time, charge, email…) or replace a whole page in Website → Policies.
 *
 * Saved on organizations.settings.storefront_policies and read by the public store through
 * get_org_public_info (SQL 219). Before that file is run the store shows the standard text.
 */
export const STOREFRONT_POLICIES_KEY = "storefront_policies";
/** Listed in get_org_public_info.store_features once the database sends the policies (SQL 219). */
export const STORE_POLICIES_FEATURE = "store_policies";

export type PolicyId = "privacy" | "terms" | "refund" | "shipping" | "contact";
export const POLICY_IDS: PolicyId[] = ["privacy", "terms", "refund", "shipping", "contact"];

/** Footer / page titles. */
export const POLICY_TITLES: Record<PolicyId, string> = {
  privacy: "Privacy Policy",
  terms: "Terms & Conditions",
  refund: "Refund & Cancellation Policy",
  shipping: "Shipping & Delivery Policy",
  contact: "Contact Us",
};

/** Short footer labels. */
export const POLICY_LINK_LABELS: Record<PolicyId, string> = {
  privacy: "Privacy policy",
  terms: "Terms & conditions",
  refund: "Refund & cancellation",
  shipping: "Shipping & delivery",
  contact: "Contact us",
};

/** Path segment after /policy/ (kept short and readable: ellanoor.in/policy/refund). */
export function isPolicyId(value: unknown): value is PolicyId {
  return typeof value === "string" && (POLICY_IDS as string[]).includes(value);
}

export const POLICY_TEXT_MAX = 12000;
export const POLICY_FIELD_MAX = 160;

export type StorefrontPolicyRules = {
  /** Customer care email; empty = not shown. */
  email: string;
  /** Customer care phone; empty = the store's WhatsApp / mobile. */
  phone: string;
  /** Shop hours for the contact page. */
  hours: string;
  /** Days after delivery to ask for a return or exchange; 0 = no returns or exchanges. */
  return_days: number;
  /** "exchange" = exchange or store credit only; "refund" = money back allowed too. */
  return_type: "refund" | "exchange";
  /** Working days for the money to reach the shopper after a refund is approved. */
  refund_days: number;
  /** Working days to pack and hand the parcel to the courier. */
  dispatch_days: number;
  /** Delivery time after dispatch, as the shopper reads it. */
  delivery_time: string;
  /** Delivery charge, as the shopper reads it. */
  shipping_charge: string;
  /** Where the shop delivers. */
  ship_to: string;
  /** City for the terms' courts; empty = the city of the shop's address. */
  city: string;
};

export type StorefrontPolicies = {
  /**
   * Pages and footer links on the website. null = never chosen: on only for the shops in
   * POLICIES_ON_BY_DEFAULT (whose owner agreed to the standard rules), off for the rest until
   * the shop checks the rules and switches them on in Website → Policies.
   */
  enabled: boolean | null;
  rules: StorefrontPolicyRules;
  /** A page the shop wrote itself (replaces the standard text). Empty = standard text. */
  custom: Record<PolicyId, string>;
};

export const DEFAULT_POLICY_RULES: StorefrontPolicyRules = {
  email: "",
  phone: "",
  hours: "Monday to Saturday, 11 AM to 8 PM",
  return_days: 7,
  return_type: "refund",
  refund_days: 7,
  dispatch_days: 2,
  delivery_time: "3 to 7 working days",
  shipping_charge: "Any delivery charge is shown in the bag before you pay.",
  ship_to: "All over India",
  city: "",
};

const EMPTY_CUSTOM: Record<PolicyId, string> = { privacy: "", terms: "", refund: "", shipping: "", contact: "" };

export const DEFAULT_STOREFRONT_POLICIES: StorefrontPolicies = { enabled: null, rules: DEFAULT_POLICY_RULES, custom: EMPTY_CUSTOM };

/** Shops whose pages are on before they choose (slug key, hyphens ignored). Ella Noor, 24 Dec 2026. */
const POLICIES_ON_BY_DEFAULT = ["ellanoor"];

/** True when the store shows the policy pages and footer links. */
export function storefrontPoliciesShown(policies: StorefrontPolicies | null | undefined, orgSlug: string | null | undefined): boolean {
  if (typeof policies?.enabled === "boolean") return policies.enabled;
  const key = (orgSlug || "").trim().toLowerCase().replace(/-/g, "");
  return POLICIES_ON_BY_DEFAULT.includes(key);
}

function line(value: unknown, max = POLICY_FIELD_MAX): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function pageText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, POLICY_TEXT_MAX);
}

function wholeNumber(value: unknown, fallback: number, max: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(0, Math.round(n)));
}

function email(value: unknown): string {
  const raw = line(value, 120);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : "";
}

/** Cleans what was saved (or typed); anything missing or bad falls back to the standard rule. */
export function cleanPolicyRules(raw: unknown): StorefrontPolicyRules {
  const row = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_POLICY_RULES;
  return {
    email: email(row.email),
    phone: line(row.phone, 40),
    hours: line(row.hours) || d.hours,
    return_days: wholeNumber(row.return_days, d.return_days, 90),
    return_type: row.return_type === "exchange" ? "exchange" : "refund",
    refund_days: wholeNumber(row.refund_days, d.refund_days, 60) || d.refund_days,
    dispatch_days: wholeNumber(row.dispatch_days, d.dispatch_days, 60) || d.dispatch_days,
    delivery_time: line(row.delivery_time) || d.delivery_time,
    shipping_charge: line(row.shipping_charge, 300) || d.shipping_charge,
    ship_to: line(row.ship_to) || d.ship_to,
    city: line(row.city, 60),
  };
}

export function parseStorefrontPolicies(orgSettings: unknown): StorefrontPolicies {
  if (!orgSettings || typeof orgSettings !== "object" || Array.isArray(orgSettings)) return DEFAULT_STOREFRONT_POLICIES;
  const raw = (orgSettings as Record<string, unknown>)[STOREFRONT_POLICIES_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return DEFAULT_STOREFRONT_POLICIES;
  const row = raw as Record<string, unknown>;
  const customRaw = row.custom && typeof row.custom === "object" && !Array.isArray(row.custom)
    ? (row.custom as Record<string, unknown>)
    : {};
  const custom = { ...EMPTY_CUSTOM };
  for (const id of POLICY_IDS) custom[id] = pageText(customRaw[id]);
  const enabled = typeof row.enabled === "boolean" ? row.enabled : null;
  return { enabled, rules: cleanPolicyRules(row.rules), custom };
}

/** What is saved: cleaned rules, and only the pages the shop wrote itself. */
export function serializeStorefrontPolicies(policies: StorefrontPolicies): {
  enabled?: boolean;
  rules: StorefrontPolicyRules;
  custom: Partial<Record<PolicyId, string>>;
} {
  const custom: Partial<Record<PolicyId, string>> = {};
  for (const id of POLICY_IDS) {
    const text = pageText(policies.custom[id]);
    if (text) custom[id] = text;
  }
  const out: ReturnType<typeof serializeStorefrontPolicies> = { rules: cleanPolicyRules(policies.rules), custom };
  if (typeof policies.enabled === "boolean") out.enabled = policies.enabled;
  return out;
}

/* ---------- page text ---------- */

export type PolicyShopFacts = {
  shopName: string;
  /** Registered / billing business name, when different from the store name. */
  businessName?: string | null;
  address?: string | null;
  /** WhatsApp / mobile of the store. */
  whatsapp?: string | null;
  websiteUrl?: string | null;
};

/** One block of a policy page: a heading, paragraphs, or a bullet list. */
export type PolicyBlock =
  | { kind: "heading"; text: string }
  | { kind: "para"; text: string }
  | { kind: "list"; items: string[] };

/** City from an address like "Shop 4, Linking Road, Bandra, Mumbai 400050". */
export function cityFromAddress(address?: string | null): string {
  const parts = (address || "")
    .split(/[,\n]/)
    .map((p) => p.replace(/\b\d{6}\b/g, "").replace(/[-–]\s*$/, "").trim())
    .filter((p) => p && !/^\d+$/.test(p));
  const states = /^(maharashtra|gujarat|rajasthan|karnataka|tamil nadu|kerala|delhi|telangana|andhra pradesh|uttar pradesh|madhya pradesh|west bengal|punjab|haryana|bihar|odisha|goa|india)$/i;
  for (let i = parts.length - 1; i >= 0; i--) {
    if (!states.test(parts[i])) return parts[i];
  }
  return "";
}

/** Phone shown to shoppers: the policy phone, else the store WhatsApp. */
export function policyPhone(rules: StorefrontPolicyRules, facts: PolicyShopFacts): string {
  if (rules.phone) return rules.phone;
  const wa = (facts.whatsapp || "").replace(/\D/g, "");
  if (!wa) return "";
  const local = wa.length === 12 && wa.startsWith("91") ? wa.slice(2) : wa;
  return local.length === 10 ? `+91 ${local.slice(0, 5)} ${local.slice(5)}` : `+${wa}`;
}

function contactLine(rules: StorefrontPolicyRules, facts: PolicyShopFacts): string {
  const phone = policyPhone(rules, facts);
  const ways = [
    phone ? `call or WhatsApp ${phone}` : null,
    rules.email ? `email ${rules.email}` : null,
  ].filter(Boolean);
  return ways.length ? ways.join(" or ") : "message us from the Contact us page";
}

function days(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

function workingDays(n: number): string {
  return `${n} working ${n === 1 ? "day" : "days"}`;
}

/** Standard text of one page, built from the shop's rules. */
export function standardPolicyBlocks(id: PolicyId, rules: StorefrontPolicyRules, facts: PolicyShopFacts): PolicyBlock[] {
  const shop = facts.shopName.trim() || "our store";
  const legal = (facts.businessName || "").trim();
  const owner = legal && legal.toLowerCase() !== shop.toLowerCase() ? `${shop} (${legal})` : shop;
  const reach = contactLine(rules, facts);
  const city = rules.city || cityFromAddress(facts.address) || "the city where our store is located";
  const site = (facts.websiteUrl || "").replace(/^https?:\/\//, "").replace(/\/+$/, "") || "this website";

  switch (id) {
    case "privacy":
      return [
        { kind: "para", text: `This website (${site}) is run by ${owner}. This policy explains what we collect when you shop with us and how we use it.` },
        { kind: "heading", text: "What we collect" },
        {
          kind: "list",
          items: [
            "Your name, mobile number, delivery address and email (if you give it) when you place an order or send an enquiry.",
            "Your order details: items, sizes, amounts and payment status.",
            "Basic technical details your browser sends (device type, pages visited), used only to keep the website working.",
          ],
        },
        { kind: "heading", text: "Payments" },
        {
          kind: "para",
          text: "Online payments are processed by our payment partners (such as Razorpay, PhonePe or your UPI app) on their secure pages. We do not see or store your card number, UPI PIN, net banking password or CVV.",
        },
        { kind: "heading", text: "How we use your details" },
        {
          kind: "list",
          items: [
            "To confirm, pack, deliver and support your order.",
            "To send you order updates, the bill and delivery details by WhatsApp, SMS or email.",
            "To keep the records that GST and accounting law require.",
            "To tell you about new arrivals or offers only if you have chosen to hear from us. You can ask us to stop at any time.",
          ],
        },
        { kind: "heading", text: "Who we share it with" },
        {
          kind: "para",
          text: "Only with the courier that delivers your parcel, the payment partner that takes your payment, and the software we use to run our store, and only as much as each needs. We never sell or rent your details. We share details with the authorities only when the law requires it.",
        },
        { kind: "heading", text: "Your choices" },
        {
          kind: "para",
          text: `This website remembers your name and number on your device so you do not type them again; you can clear it from "My orders". To see, correct or delete the details we hold about you, ${reach}.`,
        },
        { kind: "heading", text: "Changes" },
        { kind: "para", text: "We may update this policy from time to time. The latest version is always on this page." },
      ];

    case "terms":
      return [
        { kind: "para", text: `These terms apply when you browse or buy from ${site}, the online store of ${owner}. By placing an order you agree to them.` },
        { kind: "heading", text: "Products and prices" },
        {
          kind: "list",
          items: [
            "All prices are in Indian Rupees (₹) and include GST unless written otherwise.",
            "Sizes and stock are shown live from our store, but an item can sell out in the store while you are ordering. If that happens we will tell you and refund any amount paid for it.",
            "Colours can look slightly different on different screens. Handmade and embroidered pieces may have small variations; these are not defects.",
            "We may correct a price or description that was shown wrongly. If your order was affected we will contact you before going ahead, or cancel it with a full refund.",
          ],
        },
        { kind: "heading", text: "Orders and payment" },
        {
          kind: "list",
          items: [
            "Your order is confirmed once payment is received (or, where we offer it, when we confirm it with you on WhatsApp).",
            "Payments are made through secure payment partners. We are not responsible for delays or failures on the bank's or payment partner's side, but we will help you sort them out.",
            "We may refuse or cancel an order that looks fraudulent or cannot be delivered, with a full refund of any amount paid.",
          ],
        },
        { kind: "heading", text: "Delivery, returns and refunds" },
        { kind: "para", text: "Delivery, return, exchange, cancellation and refund rules are on our Shipping & Delivery and Refund & Cancellation pages, which form part of these terms." },
        { kind: "heading", text: "Use of this website" },
        {
          kind: "para",
          text: "Photos, text and designs on this website belong to us and may not be copied for business use without our permission. Please do not misuse the website or try to interfere with how it works.",
        },
        { kind: "heading", text: "Law and disputes" },
        {
          kind: "para",
          text: `These terms are governed by the laws of India. We will always try to settle a problem with you directly first. Any dispute is subject to the courts of ${city}.`,
        },
        { kind: "heading", text: "Contact" },
        { kind: "para", text: `For any question about these terms, ${reach}.` },
      ];

    case "refund": {
      const cancel: PolicyBlock[] = [
        { kind: "heading", text: "Cancelling an order" },
        {
          kind: "list",
          items: [
            `You can cancel an order before it is dispatched: ${reach}. We refund the full amount paid.`,
            "Once an order is dispatched it cannot be cancelled; you can use the return rules below after it is delivered.",
            "If we have to cancel an order (for example the item sold out), we refund the full amount paid.",
          ],
        },
      ];
      const refundTiming: PolicyBlock[] = [
        { kind: "heading", text: "How and when refunds are paid" },
        {
          kind: "list",
          items: [
            "Refunds go back to the same payment method you used (UPI, card, net banking or wallet). Cash orders are refunded by UPI or bank transfer.",
            `Once a refund is approved, the money normally reaches you within ${workingDays(rules.refund_days)}. Your bank may take a little longer to show it.`,
          ],
        },
      ];
      if (rules.return_days <= 0) {
        return [
          { kind: "para", text: `Please check sizes and details before you order. At ${shop}, items sold online cannot be returned or exchanged, except in the cases below.` },
          ...cancel,
          { kind: "heading", text: "Damaged, defective or wrong item" },
          {
            kind: "para",
            text: `If you receive a damaged, defective or wrong item, tell us within 48 hours of delivery with photos or an unboxing video: ${reach}. We will replace it or refund it in full, including any delivery charge.`,
          },
          ...refundTiming,
        ];
      }
      const exchangeOnly = rules.return_type === "exchange";
      return [
        {
          kind: "para",
          text: exchangeOnly
            ? `We want you to love what you buy from ${shop}. If something does not fit or suit you, you can exchange it or take store credit within ${days(rules.return_days)} of delivery.`
            : `We want you to love what you buy from ${shop}. If something does not fit or suit you, you can return or exchange it within ${days(rules.return_days)} of delivery.`,
        },
        ...cancel,
        { kind: "heading", text: exchangeOnly ? "Exchanges" : "Returns and exchanges" },
        {
          kind: "list",
          items: [
            `Ask within ${days(rules.return_days)} of delivery: ${reach}, with your order number and a photo of the item.`,
            "The item must be unused, unwashed and unaltered, with all tags and the original packing.",
            "Items made or altered to your measurements, and items marked final sale, cannot be returned or exchanged.",
            "We will arrange a pickup where the courier offers one, or ask you to send the parcel to our store address. We check the item when it reaches us.",
            exchangeOnly
              ? "After the check we send the new size or item, or give you store credit for the amount paid. Refunds in money are given only for damaged, defective or wrong items."
              : "After the check we send the new size or item, or refund the amount paid for it, as you choose.",
          ],
        },
        { kind: "heading", text: "Damaged, defective or wrong item" },
        {
          kind: "para",
          text: `If you receive a damaged, defective or wrong item, tell us within 48 hours of delivery with photos or an unboxing video. We will replace it or refund it in full, including any delivery charge, at no cost to you.`,
        },
        ...refundTiming,
        {
          kind: "para",
          text: "Delivery charges are not refunded when an item is returned because of size or choice, unless the law requires it.",
        },
      ];
    }

    case "shipping":
      return [
        { kind: "heading", text: "Where we deliver" },
        { kind: "para", text: `${rules.ship_to}. For delivery outside India, please contact us before ordering.` },
        { kind: "heading", text: "When your order is sent" },
        {
          kind: "list",
          items: [
            `We pack and hand your order to the courier within ${workingDays(rules.dispatch_days)} of payment (Sundays and public holidays not counted).`,
            "Items that are stitched or altered for you may take longer; we will tell you the date when you order.",
          ],
        },
        { kind: "heading", text: "Delivery time" },
        {
          kind: "para",
          text: `After dispatch, delivery usually takes ${rules.delivery_time}, depending on your pin code. Remote areas, festivals and weather can add a few days.`,
        },
        { kind: "heading", text: "Delivery charge" },
        { kind: "para", text: rules.shipping_charge },
        { kind: "heading", text: "Tracking" },
        { kind: "para", text: "We send the courier name and tracking number on WhatsApp once your parcel is dispatched." },
        ...(facts.address
          ? ([
              { kind: "heading", text: "Pick up from the store" },
              { kind: "para", text: `You can also collect your order from our store: ${facts.address}. Tell us when you order.` },
            ] as PolicyBlock[])
          : []),
        { kind: "heading", text: "Problems with delivery" },
        {
          kind: "para",
          text: `If your parcel is late, looks opened or arrives damaged, ${reach}. Please refuse a parcel that is clearly torn or tampered with.`,
        },
      ];

    case "contact": {
      const phone = policyPhone(rules, facts);
      const items = [
        legal && legal.toLowerCase() !== shop.toLowerCase() ? `Business name: ${legal}` : `Business name: ${shop}`,
        facts.address ? `Address: ${facts.address}` : null,
        phone ? `Phone / WhatsApp: ${phone}` : null,
        rules.email ? `Email: ${rules.email}` : null,
        rules.hours ? `Hours: ${rules.hours}` : null,
      ].filter((x): x is string => Boolean(x));
      return [
        { kind: "para", text: `We are happy to help with orders, sizes, delivery, returns and refunds.` },
        { kind: "list", items },
        { kind: "para", text: "We reply to messages within one working day." },
      ];
    }
  }
}

/**
 * A page the shop wrote itself → blocks. Lines starting with "#" are headings, lines starting
 * with "-" or "•" are bullets, blank lines separate paragraphs.
 */
export function customPolicyBlocks(text: string): PolicyBlock[] {
  const out: PolicyBlock[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "para", text: para.join(" ") });
    if (list.length) out.push({ kind: "list", items: list });
    para = [];
    list = [];
  };
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (!l) {
      flush();
      continue;
    }
    if (/^#+\s*/.test(l)) {
      flush();
      const h = l.replace(/^#+\s*/, "");
      if (h) out.push({ kind: "heading", text: h });
      continue;
    }
    if (/^[-•*]\s+/.test(l)) {
      if (para.length) {
        out.push({ kind: "para", text: para.join(" ") });
        para = [];
      }
      list.push(l.replace(/^[-•*]\s+/, ""));
      continue;
    }
    if (list.length) {
      out.push({ kind: "list", items: list });
      list = [];
    }
    para.push(l);
  }
  flush();
  return out;
}

/** What the store shows on one page: the shop's own text, else the standard text. */
export function policyBlocks(id: PolicyId, policies: StorefrontPolicies, facts: PolicyShopFacts): PolicyBlock[] {
  const custom = policies.custom[id]?.trim();
  return custom ? customPolicyBlocks(custom) : standardPolicyBlocks(id, policies.rules, facts);
}

/** Standard text as editable plain text (for "Start from standard text" in settings). */
export function policyBlocksToText(blocks: PolicyBlock[]): string {
  return blocks
    .map((b) => (b.kind === "heading" ? `# ${b.text}` : b.kind === "para" ? b.text : b.items.map((i) => `- ${i}`).join("\n")))
    .join("\n\n");
}
