import { describe, expect, it } from "vitest";
import { enrichPublicStorefrontShop } from "./storefrontTheme";

const shop = { name: "WHATSINLICHIS DESIGNER STUDIO LLP", slug: "lichis" };

describe("public store name, logo and address", () => {
  it("keeps the company's name and logo when the store profile is empty", () => {
    const out = enrichPublicStorefrontShop(shop, {
      business_name: "Whatsinlichis Designer Studio LLP",
      bill_barcode_settings: { logo_url: "https://cdn.example/company.png" },
      settings: {},
    });
    expect(out.display_name).toBe("Whatsinlichis Designer Studio LLP");
    expect(out.logo_url).toBe("https://cdn.example/company.png");
    expect(out.address).toBeNull();
  });

  it("shows the store profile's name, logo and address when they are set", () => {
    const out = enrichPublicStorefrontShop(shop, {
      business_name: "Whatsinlichis Designer Studio LLP",
      company_address: "Bill address, Surat",
      bill_barcode_settings: { logo_url: "https://cdn.example/company.png", upi_id: "lichis@upi" },
      settings: {
        address: "Old org address",
        storefront_profile: {
          name: "Whats In Lichis",
          logo_url: "https://cdn.example/store-logo.png",
          address: "12 Ring Road, Surat 395002",
        },
      },
    });
    expect(out.display_name).toBe("Whats In Lichis");
    expect(out.logo_url).toBe("https://cdn.example/store-logo.png");
    expect(out.address).toBe("12 Ring Road, Surat 395002");
    // The UPI app still shows the company as the payee.
    expect(out.upi_business_name).toBe("Whatsinlichis Designer Studio LLP");
    expect(out.upi_id).toBe("lichis@upi");
  });

  it("falls back to the address printed on bills when no store address is typed", () => {
    const out = enrichPublicStorefrontShop(shop, {
      company_address: "  Shop 4, Textile Market, Surat ",
      settings: {},
    });
    expect(out.address).toBe("Shop 4, Textile Market, Surat");
  });

  it("prefers the organisation's own address over the bill address", () => {
    const out = enrichPublicStorefrontShop(shop, {
      company_address: "Bill address",
      settings: { address: "Org address" },
    });
    expect(out.address).toBe("Org address");
  });

  it("returns the shop unchanged when the organisation info did not load", () => {
    expect(enrichPublicStorefrontShop(shop, null)).toBe(shop);
  });
});
