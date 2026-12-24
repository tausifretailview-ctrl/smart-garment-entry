import { parseStorefrontHideOutOfStock, STOREFRONT_HIDE_OUT_OF_STOCK_KEY } from "@/lib/storefrontOutOfStock";
import {
  parseStorefrontDiscountSetting,
  STOREFRONT_DISCOUNT_KEY,
  type StorefrontDiscountSetting,
} from "@/lib/storefrontDiscount";
import { supabase } from "@/integrations/supabase/client";
import {
  STORE_POLICIES_FEATURE,
  STOREFRONT_POLICIES_KEY,
  parseStorefrontPolicies,
  serializeStorefrontPolicies,
  type StorefrontPolicies,
} from "@/lib/storefrontPolicies";
import type { Json } from "@/integrations/supabase/types";
import { compressImageFile } from "@/lib/compressImage";
import { fetchAllRows, fetchInIdBatches, type RangeQuery } from "@/lib/data/fetchInIdBatches";
import { websiteFrom } from "@/lib/websiteDb";
import {
  STOREFRONT_BANNERS_KEY,
  STOREFRONT_BANNERS_MAX,
  parseStorefrontBanners,
  type StorefrontBanner,
} from "@/lib/storefrontBanners";
import {
  STOREFRONT_VIDEOS_KEY,
  STOREFRONT_VIDEOS_MAX,
  parseStorefrontVideos,
  storefrontVideoFileProblem,
  type StorefrontVideo,
} from "@/lib/storefrontVideos";
import { STOREFRONT_SHOWCASE_KEY, parseStorefrontShowcase } from "@/lib/storefrontShowcase";
import { STOREFRONT_SIGNALS_KEY, parseStorefrontSignalsEnabled } from "@/lib/storefrontSignals";
import {
  STOREFRONT_CURRENCY_KEY,
  STOREFRONT_STRIPS_KEY,
  parseStorefrontCurrency,
  parseStorefrontStrips,
  type StorefrontCurrency,
  type StripId,
} from "@/lib/storefrontStrips";
import {
  STOREFRONT_REQUESTS_KEY,
  parseStorefrontRequestSwitches,
  type StorefrontRequests,
} from "@/lib/storefrontRequests";
import {
  STOREFRONT_SIZE_HELPER_KEY,
  parseStorefrontSizeHelper,
  serializeStorefrontSizeHelper,
  type StorefrontSizeHelper,
} from "@/lib/sizeHelper";
import {
  STOREFRONT_TRIAL_ROOM_KEY,
  parseStorefrontTrialRoom,
  serializeStorefrontTrialRoom,
  type StorefrontTrialRoom,
} from "@/lib/trialRoom";
import {
  STOREFRONT_THEME_KEY,
  parseStorefrontTheme,
  type StorefrontThemeId,
} from "@/lib/storefrontThemes";

import {
  STOREFRONT_PROFILE_KEY,
  parseStorefrontProfile,
  serializeStorefrontProfile,
  storeLogoExtension,
  storeLogoFileProblem,
  storeProfileIsLive,
  type StorefrontProfile,
} from "@/lib/storefrontProfile";

function asSettings(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

async function readOrgSettings(orgId: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.from("organizations").select("settings").eq("id", orgId).maybeSingle();
  if (error) throw error;
  return asSettings(data?.settings);
}

/**
 * Merge keys into organizations.settings. An update the user is not allowed to make
 * comes back with no error and no rows, so the changed row is read back.
 */
async function patchOrgSettings(orgId: string, patch: Record<string, unknown>, what: string): Promise<void> {
  const next = { ...(await readOrgSettings(orgId)), ...patch };
  const { data, error } = await supabase
    .from("organizations")
    .update({ settings: next as Json })
    .eq("id", orgId)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new Error(`Only an organization admin can change ${what}.`);
  }
}

export type StorefrontLook = {
  theme: StorefrontThemeId | null;
  banners: StorefrontBanner[];
  videos: StorefrontVideo[];
  /** Product slideshow on the home page; on unless switched off. */
  showcase: boolean;
};

export async function loadStorefrontLook(orgId: string): Promise<StorefrontLook> {
  const settings = await readOrgSettings(orgId);
  return {
    theme: parseStorefrontTheme(settings),
    banners: parseStorefrontBanners(settings),
    videos: parseStorefrontVideos(settings),
    showcase: parseStorefrontShowcase(settings),
  };
}

export async function saveStorefrontTheme(orgId: string, theme: StorefrontThemeId): Promise<void> {
  await patchOrgSettings(orgId, { [STOREFRONT_THEME_KEY]: theme }, "the store theme");
}

export async function saveStorefrontBanners(orgId: string, banners: StorefrontBanner[]): Promise<void> {
  await patchOrgSettings(
    orgId,
    { [STOREFRONT_BANNERS_KEY]: banners.slice(0, STOREFRONT_BANNERS_MAX) },
    "the store banners",
  );
}

export async function saveStorefrontShowcase(orgId: string, enabled: boolean): Promise<void> {
  await patchOrgSettings(orgId, { [STOREFRONT_SHOWCASE_KEY]: enabled }, "the product slideshow");
}

/** Live shop signals switch (best sellers, selling fast, just arrived, complete the look). */
export async function loadStorefrontSignalsEnabled(orgId: string): Promise<boolean> {
  return parseStorefrontSignalsEnabled(await readOrgSettings(orgId));
}

export async function saveStorefrontSignalsEnabled(orgId: string, enabled: boolean): Promise<void> {
  await patchOrgSettings(orgId, { [STOREFRONT_SIGNALS_KEY]: { enabled } }, "the live shop signals setting");
}

/** "Out of stock: remove from website" (Website → Theme). */
export async function loadStorefrontHideOutOfStock(orgId: string): Promise<boolean> {
  return parseStorefrontHideOutOfStock(await readOrgSettings(orgId));
}

export async function saveStorefrontHideOutOfStock(orgId: string, enabled: boolean): Promise<void> {
  await patchOrgSettings(orgId, { [STOREFRONT_HIDE_OUT_OF_STOCK_KEY]: { enabled } }, "the out-of-stock setting");
}

/** "Discount on all products" (Website → Theme): % or ₹ off every website price. */
export async function loadStorefrontDiscount(orgId: string): Promise<StorefrontDiscountSetting> {
  return parseStorefrontDiscountSetting(await readOrgSettings(orgId));
}

export async function saveStorefrontDiscount(orgId: string, setting: StorefrontDiscountSetting): Promise<void> {
  const clean = parseStorefrontDiscountSetting({ [STOREFRONT_DISCOUNT_KEY]: setting });
  await patchOrgSettings(orgId, { [STOREFRONT_DISCOUNT_KEY]: clean }, "the website discount");
}

/** Notice strips and currency picker (Website → Theme → Notices & currency). */
export async function loadStorefrontStripsAndCurrency(
  orgId: string,
): Promise<{ strips: Record<StripId, string[] | null>; currency: StorefrontCurrency }> {
  const settings = await readOrgSettings(orgId);
  return { strips: parseStorefrontStrips(settings), currency: parseStorefrontCurrency(settings) };
}

export async function saveStorefrontStripsAndCurrency(
  orgId: string,
  strips: Record<StripId, string[]>,
  currency: StorefrontCurrency,
): Promise<void> {
  await patchOrgSettings(
    orgId,
    {
      [STOREFRONT_STRIPS_KEY]: strips,
      [STOREFRONT_CURRENCY_KEY]: { enabled: currency.enabled, rates: currency.rates },
    },
    "the notices and currency settings",
  );
}

/** "Reserve & try in store" and "Tell me when it's back" switches (Website → Theme). */
export async function loadStorefrontRequestSwitches(orgId: string): Promise<StorefrontRequests> {
  return parseStorefrontRequestSwitches(await readOrgSettings(orgId));
}

export async function saveStorefrontRequestSwitches(orgId: string, switches: StorefrontRequests): Promise<void> {
  await patchOrgSettings(
    orgId,
    { [STOREFRONT_REQUESTS_KEY]: { reserve: switches.reserve, restock: switches.restock } },
    "the store request settings",
  );
}

/** "Find my size" switch and size chart (Website → Theme). */
export async function loadStorefrontSizeHelper(orgId: string): Promise<StorefrontSizeHelper> {
  return parseStorefrontSizeHelper(await readOrgSettings(orgId));
}

export async function saveStorefrontSizeHelper(orgId: string, helper: StorefrontSizeHelper): Promise<void> {
  await patchOrgSettings(
    orgId,
    { [STOREFRONT_SIZE_HELPER_KEY]: serializeStorefrontSizeHelper(helper) },
    "the size helper",
  );
}

/** AI Trial Room switch and daily limit (Website → Theme). */
export async function loadStorefrontTrialRoom(orgId: string): Promise<StorefrontTrialRoom> {
  return parseStorefrontTrialRoom(await readOrgSettings(orgId));
}

export async function saveStorefrontTrialRoom(orgId: string, room: StorefrontTrialRoom): Promise<void> {
  await patchOrgSettings(orgId, { [STOREFRONT_TRIAL_ROOM_KEY]: serializeStorefrontTrialRoom(room) }, "the trial room");
}

export type TrialRoomSetup = {
  /** The trial-room SQL has run (usage table readable). */
  database: boolean;
  /** The storefront-try-on function answers. */
  deployed: boolean;
  /** The function has its AI key. */
  aiConfigured: boolean;
  /** Try-ons run for this shop in the last 24 hours. */
  usedToday: number;
};

/** What is in place for the trial room, so the switch is only offered when a try-on can work. */
export async function loadTrialRoomSetup(orgId: string): Promise<TrialRoomSetup> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [usage, status] = await Promise.all([
    supabase
      .from("storefront_tryons" as never)
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .gte("created_at", since),
    supabase.functions
      .invoke("storefront-try-on", { body: { action: "status" } })
      .then((r) => (r.error ? null : (r.data as { deployed?: unknown; aiConfigured?: unknown } | null)))
      .catch(() => null),
  ]);
  return {
    database: !usage.error,
    deployed: status?.deployed === true,
    aiConfigured: status?.aiConfigured === true,
    usedToday: usage.error ? 0 : usage.count ?? 0,
  };
}

export async function saveStorefrontVideos(orgId: string, videos: StorefrontVideo[]): Promise<void> {
  await patchOrgSettings(
    orgId,
    { [STOREFRONT_VIDEOS_KEY]: videos.slice(0, STOREFRONT_VIDEOS_MAX) },
    "the store videos",
  );
}

/** Upload one home-page video (as is, no re-encoding) to the store's public bucket; returns its URL. */
export async function uploadStorefrontVideo(orgId: string, file: File): Promise<string> {
  const problem = storefrontVideoFileProblem(file);
  if (problem) throw new Error(problem);
  const ext = (file.name.match(/\.(mp4|webm|mov|m4v)$/i)?.[1] || "mp4").toLowerCase();
  const path = `${orgId}/videos/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from("website-photos").upload(path, file, {
    contentType: file.type || "video/mp4",
    cacheControl: "604800",
    upsert: false,
  });
  if (error) throw error;
  return supabase.storage.from("website-photos").getPublicUrl(path).data.publicUrl;
}

/** Upload one banner image to the store's public photo bucket and return its URL. */
export async function uploadStorefrontBannerImage(orgId: string, file: File): Promise<string> {
  // Banners run edge to edge on a desktop screen, so keep more pixels than a product photo,
  // but as WebP: about a third of the JPEG's size for the same look, which phones on mobile
  // data feel most (Ella Noor's 1760×2200 JPEG banner was 375 KB; WebP at 1600×2000 ≈ 160 KB).
  const blob = await compressImageFile(file, 2000, 0.8, "image/webp");
  const webp = blob.type === "image/webp";
  const path = `${orgId}/banners/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${webp ? "webp" : "jpg"}`;
  const { error } = await supabase.storage.from("website-photos").upload(path, blob, {
    contentType: webp ? "image/webp" : "image/jpeg",
    // Each upload gets a new file name, so phones and the CDN may keep it for a week.
    cacheControl: "604800",
    upsert: true,
  });
  if (error) throw error;
  return supabase.storage.from("website-photos").getPublicUrl(path).data.publicUrl;
}

/** A published product the shop can tag on a home-page video. */
export type VideoTagChoice = { productId: string; name: string; photo: string | null };

/** Published (active) website products with their names, for the "Tag products" picker. */
export async function loadVideoTagChoices(orgId: string): Promise<VideoTagChoice[]> {
  const listings = await fetchAllRows<{
    product_id: string;
    display_name: string | null;
    photo_urls: string[] | null;
  }>(
    () =>
      websiteFrom("website_products")
        .select("product_id, display_name, photo_urls, display_order, id")
        .eq("organization_id", orgId)
        .eq("is_active", true)
        .order("display_order", { ascending: true })
        .order("id") as unknown as RangeQuery<{
        product_id: string;
        display_name: string | null;
        photo_urls: string[] | null;
      }>,
  );
  const names = await fetchInIdBatches<{ id: string; product_name: string | null; image_url: string | null }>(
    listings.map((l) => l.product_id),
    (batch) =>
      supabase
        .from("products")
        .select("id, product_name, image_url")
        .eq("organization_id", orgId)
        .in("id", batch)
        .order("id"),
  );
  const byId = new Map(names.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const choices: VideoTagChoice[] = [];
  for (const l of listings) {
    if (seen.has(l.product_id)) continue;
    seen.add(l.product_id);
    const product = byId.get(l.product_id);
    choices.push({
      productId: l.product_id,
      name: l.display_name?.trim() || product?.product_name || "Product",
      photo: (Array.isArray(l.photo_urls) ? l.photo_urls[0] : null) || product?.image_url || null,
    });
  }
  return choices;
}

/** Store name, logo and address for the public store (Website → Store profile). */
export async function loadStorefrontProfile(orgId: string): Promise<StorefrontProfile> {
  return parseStorefrontProfile(await readOrgSettings(orgId));
}

export async function saveStorefrontProfile(orgId: string, profile: StorefrontProfile): Promise<void> {
  await patchOrgSettings(
    orgId,
    { [STOREFRONT_PROFILE_KEY]: serializeStorefrontProfile(profile) },
    "the store name, logo and address",
  );
}

/**
 * Upload the store logo as it is (no re-encoding, so a see-through PNG stays see-through)
 * to the store's public bucket; returns its URL.
 */
export async function uploadStorefrontLogo(orgId: string, file: File): Promise<string> {
  const problem = storeLogoFileProblem(file);
  if (problem) throw new Error(problem);
  const path = `${orgId}/logo/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${storeLogoExtension(file.type)}`;
  const { error } = await supabase.storage.from("website-photos").upload(path, file, {
    contentType: file.type,
    cacheControl: "604800",
    upsert: false,
  });
  if (error) throw error;
  return supabase.storage.from("website-photos").getPublicUrl(path).data.publicUrl;
}

/**
 * True when the public store will show the store profile: the database function that feeds
 * the store sends it (supabase/migrations/20270818120000). False on any failure.
 */
export async function loadStoreProfileIsLive(orgSlug: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("get_org_public_info" as never, { p_slug: orgSlug } as never);
    if (error) return false;
    return storeProfileIsLive(data as { store_features?: unknown } | null);
  } catch {
    return false;
  }
}

/** Website → Policies: rules for the standard policy pages and the shop's own page texts. */
export async function loadStorefrontPolicies(orgId: string): Promise<StorefrontPolicies> {
  return parseStorefrontPolicies(await readOrgSettings(orgId));
}

export async function saveStorefrontPolicies(orgId: string, policies: StorefrontPolicies): Promise<void> {
  await patchOrgSettings(
    orgId,
    { [STOREFRONT_POLICIES_KEY]: serializeStorefrontPolicies(policies) },
    "the website policy pages",
  );
}

/**
 * True when the database sends the saved policy rules to the public store (SQL 219 has run).
 * Until then the store shows the standard rules.
 */
export async function loadStorePoliciesAreLive(orgSlug: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("get_org_public_info" as never, { p_slug: orgSlug } as never);
    if (error || !data) return false;
    const features = (data as { store_features?: unknown }).store_features;
    return Array.isArray(features) && features.includes(STORE_POLICIES_FEATURE);
  } catch {
    return false;
  }
}
