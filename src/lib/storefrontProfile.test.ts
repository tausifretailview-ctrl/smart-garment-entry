import { describe, expect, it } from "vitest";
import {
  EMPTY_STOREFRONT_PROFILE,
  parseStorefrontProfile,
  serializeStorefrontProfile,
  storeLogoExtension,
  storeLogoFileProblem,
  storeProfileIsLive,
} from "./storefrontProfile";

describe("store profile (name, logo, address for the public store)", () => {
  it("is empty when the shop saved nothing", () => {
    expect(parseStorefrontProfile(null)).toEqual(EMPTY_STOREFRONT_PROFILE);
    expect(parseStorefrontProfile({})).toEqual(EMPTY_STOREFRONT_PROFILE);
    expect(parseStorefrontProfile({ storefront_profile: "x" })).toEqual(EMPTY_STOREFRONT_PROFILE);
    expect(parseStorefrontProfile({ storefront_profile: [] })).toEqual(EMPTY_STOREFRONT_PROFILE);
  });

  it("reads the saved values and tidies spaces", () => {
    expect(
      parseStorefrontProfile({
        storefront_profile: {
          name: "  Whats In   Lichis ",
          logo_url: "https://cdn.example/logo.png",
          address: "12 Ring Road,\n Surat  395002",
        },
      }),
    ).toEqual({
      name: "Whats In Lichis",
      logo_url: "https://cdn.example/logo.png",
      address: "12 Ring Road, Surat 395002",
    });
  });

  it("drops a logo that is not a web address", () => {
    const parse = (logo_url: unknown) => parseStorefrontProfile({ storefront_profile: { logo_url } }).logo_url;
    expect(parse("javascript:alert(1)")).toBe("");
    expect(parse("http://insecure.example/logo.png")).toBe("");
    expect(parse("https://cdn.example/a b.png")).toBe("");
    expect(parse(42)).toBe("");
  });

  it("cuts an over-long name or address", () => {
    const parsed = parseStorefrontProfile({ storefront_profile: { name: "N".repeat(200), address: "A".repeat(900) } });
    expect(parsed.name).toHaveLength(80);
    expect(parsed.address).toHaveLength(300);
  });

  it("saves only the values that were typed", () => {
    expect(serializeStorefrontProfile({ name: " Lichis ", logo_url: "", address: "   " })).toEqual({ name: "Lichis" });
    expect(serializeStorefrontProfile({})).toEqual({});
    expect(serializeStorefrontProfile({ logo_url: "https://cdn.example/l.png", address: "Surat" })).toEqual({
      logo_url: "https://cdn.example/l.png",
      address: "Surat",
    });
  });

  it("knows when the database sends the profile to the store", () => {
    expect(storeProfileIsLive({ store_features: ["reserve_try", "store_profile"] })).toBe(true);
    expect(storeProfileIsLive({ store_features: ["reserve_try"] })).toBe(false);
    expect(storeProfileIsLive(null)).toBe(false);
    expect(storeProfileIsLive({})).toBe(false);
  });

  it("checks the logo file", () => {
    expect(storeLogoFileProblem({ type: "image/png", size: 40_000 })).toBeNull();
    expect(storeLogoFileProblem({ type: "image/svg+xml", size: 4_000 })).toMatch(/PNG, JPG/);
    expect(storeLogoFileProblem({ type: "application/pdf", size: 40_000 })).toMatch(/PNG, JPG/);
    expect(storeLogoFileProblem({ type: "image/jpeg", size: 3 * 1024 * 1024 })).toMatch(/over 2 MB/);
    expect(storeLogoFileProblem({ type: "image/png", size: 0 })).toMatch(/empty/);
    expect(storeLogoExtension("image/png")).toBe("png");
    expect(storeLogoExtension("image/webp")).toBe("webp");
    expect(storeLogoExtension("image/jpeg")).toBe("jpg");
  });
});
