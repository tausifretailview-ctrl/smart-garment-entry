/**
 * Website → Store profile: the shop's own name, logo and address for its public store.
 *
 * Saved on organizations.settings.storefront_profile and read by the public store through
 * get_org_public_info (20270818120000). Every value is optional: an empty one keeps what the
 * store showed before (the company name, the company logo and the company address), so a shop
 * that types nothing here sees no change.
 */
export const STOREFRONT_PROFILE_KEY = "storefront_profile";
/** Listed in get_org_public_info.store_features once the database returns the profile. */
export const STORE_PROFILE_FEATURE = "store_profile";

export const STORE_PROFILE_NAME_MAX = 80;
export const STORE_PROFILE_ADDRESS_MAX = 300;
/** A logo is a small picture; a bigger file is almost always a photo picked by mistake. */
export const STORE_LOGO_MAX_BYTES = 2 * 1024 * 1024;

export type StorefrontProfile = { name: string; logo_url: string; address: string };

export const EMPTY_STOREFRONT_PROFILE: StorefrontProfile = { name: "", logo_url: "", address: "" };

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Only a web address can be shown as a logo. */
function logoUrl(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  return /^https:\/\/\S+$/i.test(raw) && raw.length <= 600 ? raw : "";
}

export function parseStorefrontProfile(orgSettings: unknown): StorefrontProfile {
  if (!orgSettings || typeof orgSettings !== "object" || Array.isArray(orgSettings)) return EMPTY_STOREFRONT_PROFILE;
  const raw = (orgSettings as Record<string, unknown>)[STOREFRONT_PROFILE_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return EMPTY_STOREFRONT_PROFILE;
  const row = raw as Record<string, unknown>;
  return {
    name: text(row.name, STORE_PROFILE_NAME_MAX),
    logo_url: logoUrl(row.logo_url),
    address: text(row.address, STORE_PROFILE_ADDRESS_MAX),
  };
}

/** What is saved: cleaned values, empty ones left out. */
export function serializeStorefrontProfile(profile: Partial<StorefrontProfile>): Partial<StorefrontProfile> {
  const out: Partial<StorefrontProfile> = {};
  const name = text(profile.name, STORE_PROFILE_NAME_MAX);
  const logo = logoUrl(profile.logo_url);
  const address = text(profile.address, STORE_PROFILE_ADDRESS_MAX);
  if (name) out.name = name;
  if (logo) out.logo_url = logo;
  if (address) out.address = address;
  return out;
}

/** True once the database sends the store profile to the public store (the SQL file has run). */
export function storeProfileIsLive(orgInfo: { store_features?: unknown } | null | undefined): boolean {
  return Array.isArray(orgInfo?.store_features) && orgInfo.store_features.includes(STORE_PROFILE_FEATURE);
}

const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/** Why a file cannot be used as the store logo, or null when it can. */
export function storeLogoFileProblem(file: { type: string; size: number }): string | null {
  if (!LOGO_TYPES.has(file.type)) return "Choose a PNG, JPG or WebP picture for the logo.";
  if (file.size > STORE_LOGO_MAX_BYTES) return "The logo file is over 2 MB. Choose a smaller picture.";
  if (file.size === 0) return "That file is empty.";
  return null;
}

/** File ending for the stored logo. */
export function storeLogoExtension(type: string): string {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  return "jpg";
}
