import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fromMock = vi.fn();
const rpcMock = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (...args: unknown[]) => fromMock(...args),
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

import {
  appendCustomerPageLinkLine,
  appendGoogleReviewLine,
  buildCustomerPageUrl,
  createCustomerPageLinkForSale,
  createCustomerPageLinkForWhatsApp,
  customerPageBaseDomain,
  customerPageLinkFailureMessage,
} from "./customerPageLink";
import { applyWhatsAppTemplatePlaceholders } from "./whatsappInvoiceCaption";

function tableReturning(rows: Record<string, unknown>) {
  fromMock.mockImplementation((table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: () => Promise.resolve({ data: rows[table] ?? null, error: null }),
    };
    return chain;
  });
}

describe("customer page link helpers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("normalises the base domain", () => {
    vi.stubEnv("VITE_CUSTOMER_PAGE_DOMAIN", " https://Ezzy.Shop/ ");
    expect(customerPageBaseDomain()).toBe("ezzy.shop");
  });

  it("builds the /t/<token> url on the shop subdomain", () => {
    expect(buildCustomerPageUrl("Demo", "abc123", "ezzy.shop")).toBe("https://demo.ezzy.shop/t/abc123?shop=demo");
  });

  it("appends the link once, only when present", () => {
    expect(appendCustomerPageLinkLine("Hi\n", "")).toBe("Hi\n");
    expect(appendCustomerPageLinkLine("Hi\n", "https://x/t/1")).toBe(
      "Hi\n\n🧾 View your bill: https://x/t/1\n⭐ Review your shopping: https://x/t/1#rate",
    );
    // A template that already shows the bill link still gets the review line, once.
    expect(appendCustomerPageLinkLine("See https://x/t/1", "https://x/t/1")).toBe(
      "See https://x/t/1\n\n⭐ Review your shopping: https://x/t/1#rate",
    );
    // PDF caption: review line only.
    expect(appendCustomerPageLinkLine("Hi", "https://x/t/1", { billLine: false })).toBe(
      "Hi\n\n⭐ Review your shopping: https://x/t/1#rate",
    );
    const once = appendCustomerPageLinkLine("Hi", "https://x/t/1");
    expect(appendCustomerPageLinkLine(once, "https://x/t/1")).toBe(once);
  });

  it("customer points on: adds the points & offers link, once", () => {
    const out = appendCustomerPageLinkLine("Hi", "https://x/t/1", { billLine: false, pointsLine: true });
    expect(out).toBe("Hi\n\n🎁 Your points & offers: https://x/t/1#points\n⭐ Review your shopping: https://x/t/1#rate");
    expect(appendCustomerPageLinkLine(out, "https://x/t/1", { billLine: false, pointsLine: true })).toBe(out);
    expect(appendCustomerPageLinkLine("Hi", "", { pointsLine: true })).toBe("Hi");
  });

  it("falls back to the Google review link without a bill link", () => {
    expect(appendGoogleReviewLine("Hi", "https://g.page/r/abc/review")).toBe(
      "Hi\n\n⭐ Review your shopping: https://g.page/r/abc/review",
    );
    expect(appendGoogleReviewLine("Hi", "")).toBe("Hi");
    expect(appendGoogleReviewLine("Hi", "not a link")).toBe("Hi");
    expect(appendGoogleReviewLine("Rate https://g.page/r/abc", "https://g.page/r/abc")).toBe("Rate https://g.page/r/abc");
  });

  it("fills {customer_page_link} in templates", () => {
    const out = applyWhatsAppTemplatePlaceholders(
      "Bill: {CUSTOMER_PAGE_LINK}",
      { customer_page_link: "https://x/t/1" },
      "Shop",
    );
    expect(out).toBe("Bill: https://x/t/1");
  });
});

describe("createCustomerPageLinkForWhatsApp", () => {
  beforeEach(() => {
    fromMock.mockReset();
    rpcMock.mockReset();
    vi.stubEnv("VITE_CUSTOMER_PAGE_DOMAIN", "ezzy.shop");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the link when the shop has it on", async () => {
    tableReturning({
      customer_page_settings: { enabled: true, add_link_to_whatsapp: true },
      organizations: { public_subdomain: "demo" },
    });
    rpcMock.mockResolvedValue({ data: { ok: true, token: "tok" }, error: null });
    await expect(createCustomerPageLinkForWhatsApp("org", "sale")).resolves.toBe("https://demo.ezzy.shop/t/tok?shop=demo");
    expect(rpcMock).toHaveBeenCalledWith("create_customer_link", { p_sale_id: "sale" });
  });

  it("does not create a link when the WhatsApp switch is off", async () => {
    tableReturning({
      customer_page_settings: { enabled: true, add_link_to_whatsapp: false },
      organizations: { public_subdomain: "demo" },
    });
    await expect(createCustomerPageLinkForWhatsApp("org", "sale")).resolves.toBe("");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("switch off but customer points on (Settings → Sale): the message still gets the app link", async () => {
    tableReturning({
      customer_page_settings: { enabled: true, add_link_to_whatsapp: false },
      organizations: { public_subdomain: "demo" },
      settings: { sale_settings: { enable_points_system: true } },
    });
    rpcMock.mockResolvedValue({ data: { ok: true, token: "tok" }, error: null });
    await expect(createCustomerPageLinkForWhatsApp("org", "sale")).resolves.toBe("https://demo.ezzy.shop/t/tok?shop=demo");
  });

  it("switch off and points off: no link; Customer page off: no link even with points on", async () => {
    tableReturning({
      customer_page_settings: { enabled: true, add_link_to_whatsapp: false },
      organizations: { public_subdomain: "demo" },
      settings: { sale_settings: { enable_points_system: false } },
    });
    await expect(createCustomerPageLinkForWhatsApp("org", "sale")).resolves.toBe("");
    tableReturning({
      customer_page_settings: { enabled: false, add_link_to_whatsapp: true },
      organizations: { public_subdomain: "demo" },
      settings: { sale_settings: { enable_points_system: true } },
    });
    await expect(createCustomerPageLinkForWhatsApp("org", "sale")).resolves.toBe("");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("does not create a link when the shop has no subdomain", async () => {
    tableReturning({
      customer_page_settings: { enabled: true, add_link_to_whatsapp: true },
      organizations: { public_subdomain: null },
    });
    await expect(createCustomerPageLinkForWhatsApp("org", "sale")).resolves.toBe("");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("does nothing when the customer domain is not configured", async () => {
    vi.stubEnv("VITE_CUSTOMER_PAGE_DOMAIN", "");
    await expect(createCustomerPageLinkForWhatsApp("org", "sale")).resolves.toBe("");
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("returns empty on an RPC error (bill without a valid mobile)", async () => {
    tableReturning({
      customer_page_settings: { enabled: true, add_link_to_whatsapp: true },
      organizations: { public_subdomain: "demo" },
    });
    rpcMock.mockResolvedValue({ data: null, error: { message: "Sale has no valid mobile number" } });
    await expect(createCustomerPageLinkForWhatsApp("org", "sale")).resolves.toBe("");
  });
});

describe("createCustomerPageLinkForSale (copy button)", () => {
  beforeEach(() => {
    fromMock.mockReset();
    rpcMock.mockReset();
    vi.stubEnv("VITE_CUSTOMER_PAGE_DOMAIN", "ezzy.shop");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("makes the link even when the WhatsApp switch is off", async () => {
    tableReturning({
      customer_page_settings: { enabled: true, add_link_to_whatsapp: false },
      organizations: { public_subdomain: "demo" },
    });
    rpcMock.mockResolvedValue({ data: { ok: true, token: "tok" }, error: null });
    await expect(createCustomerPageLinkForSale("org", "sale")).resolves.toEqual({
      ok: true,
      url: "https://demo.ezzy.shop/t/tok?shop=demo",
    });
  });

  it("says why it cannot make a link", async () => {
    vi.stubEnv("VITE_CUSTOMER_PAGE_DOMAIN", "");
    tableReturning({ customer_page_settings: { enabled: true } });
    expect(await createCustomerPageLinkForSale("org", "sale")).toMatchObject({ ok: false, reason: "no_domain" });
    // Feature not turned on: a missing web address is not worth reporting.
    tableReturning({ customer_page_settings: { enabled: false } });
    expect(await createCustomerPageLinkForSale("org", "sale")).toMatchObject({ ok: false, reason: "page_off" });
    tableReturning({});
    expect(await createCustomerPageLinkForSale("org", "sale")).toMatchObject({ ok: false, reason: "page_off" });
    expect(rpcMock).not.toHaveBeenCalled();

    vi.stubEnv("VITE_CUSTOMER_PAGE_DOMAIN", "ezzy.shop");
    tableReturning({ customer_page_settings: { enabled: false, add_link_to_whatsapp: true } });
    expect(await createCustomerPageLinkForSale("org", "sale")).toMatchObject({ ok: false, reason: "page_off" });

    tableReturning({
      customer_page_settings: { enabled: true, add_link_to_whatsapp: true },
      organizations: { public_subdomain: null },
    });
    expect(await createCustomerPageLinkForSale("org", "sale")).toMatchObject({ ok: false, reason: "no_subdomain" });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("explains a bill with no valid mobile", async () => {
    tableReturning({
      customer_page_settings: { enabled: true, add_link_to_whatsapp: true },
      organizations: { public_subdomain: "demo" },
    });
    rpcMock.mockResolvedValue({ data: null, error: { message: "Sale has no valid mobile number" } });
    const result = await createCustomerPageLinkForSale("org", "sale");
    expect(result.ok).toBe(false);
    if (result.ok === false) expect(customerPageLinkFailureMessage(result)).toMatch(/10-digit mobile/);
  });
});

describe("customerAppLinkProblem", () => {
  it("says what stops the Bills & Offers link", async () => {
    const { customerAppLinkProblem } = await import("./customerPageLink");
    expect(customerAppLinkProblem({ baseDomain: "", pageEnabled: true, subdomain: "prc" })).toBe("no_domain");
    expect(customerAppLinkProblem({ baseDomain: "ezzy.shop", pageEnabled: false, subdomain: "prc" })).toBe("page_off");
    expect(customerAppLinkProblem({ baseDomain: "ezzy.shop", pageEnabled: true, subdomain: " " })).toBe("no_subdomain");
    expect(customerAppLinkProblem({ baseDomain: "ezzy.shop", pageEnabled: true, subdomain: "prc" })).toBeNull();
  });
});
