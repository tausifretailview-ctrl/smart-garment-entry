import type { SyntheticEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { compressImageFile } from "@/lib/compressImage";

/**
 * Small copies of product and website photos.
 *
 * Every photo uploaded to product-images or website-photos gets a small WebP copy next to it,
 * at the same path plus ".thumb.webp". Lists, POS, the phone app and store product cards show
 * the small copy (a few times lighter than the 100-180 KB full photo); the full photo still opens on tap.
 *
 * Old photos have no small copy until "Make small photos" runs for the shop, so every place that
 * shows a small copy falls back to the full photo when it is missing (thumbImgProps / onError).
 * Made in the browser at upload: no image-resizing service, so no extra cloud cost.
 */

export const THUMB_SUFFIX = ".thumb.webp";
/** Long edge in pixels: sharp on a 2-column phone grid at 3x and on desktop store cards. */
export const THUMB_MAX_EDGE = 640;
const THUMB_QUALITY = 0.75;
export const THUMB_BUCKETS = ["product-images", "website-photos"] as const;
export type ThumbBucket = (typeof THUMB_BUCKETS)[number];

const PUBLIC_MARKER = "/storage/v1/object/public/";

/** Bucket and path of a public photo URL in one of our photo buckets, else null. */
export function photoStorageRef(url: string | null | undefined): { bucket: ThumbBucket; path: string } | null {
  if (typeof url !== "string" || !url) return null;
  const at = url.indexOf(PUBLIC_MARKER);
  if (at < 0) return null;
  const rest = url.slice(at + PUBLIC_MARKER.length).split(/[?#]/)[0];
  const slash = rest.indexOf("/");
  if (slash < 0) return null;
  const bucket = rest.slice(0, slash) as ThumbBucket;
  if (!THUMB_BUCKETS.includes(bucket)) return null;
  const path = rest.slice(slash + 1);
  if (!path || path.endsWith(THUMB_SUFFIX) || !/\.(jpe?g|png|webp)$/i.test(path)) return null;
  return { bucket, path };
}

export function thumbPathFor(path: string): string {
  return `${path}${THUMB_SUFFIX}`;
}

/** URL of the small copy of a photo, or the URL as it is when it has none (GIF, other sites…). */
export function thumbUrlFor(url: string | null | undefined): string {
  if (typeof url !== "string") return "";
  const ref = photoStorageRef(url);
  if (!ref) return url;
  const base = url.split(/[?#]/)[0];
  return `${base}${THUMB_SUFFIX}`;
}

/** onError for an <img> showing a small copy: switch to the full photo once, then let it fail. */
export function fallBackToFullPhoto(full: string) {
  return (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    // Remember which photo already fell back, so a broken full photo doesn't loop.
    if (!full || img.dataset.thumbFallback === full) return;
    img.dataset.thumbFallback = full;
    img.src = full;
  };
}

/** src + onError for an <img> that should show the small copy of `url`. */
export function thumbImgProps(url: string | null | undefined): {
  src: string;
  onError?: (e: SyntheticEvent<HTMLImageElement>) => void;
} {
  const full = typeof url === "string" ? url : "";
  const src = thumbUrlFor(full);
  return src === full ? { src } : { src, onError: fallBackToFullPhoto(full) };
}

/** Make the small copy of an image (WebP, JPEG where the browser can't write WebP). */
export async function makeThumbBlob(file: Blob): Promise<Blob | null> {
  try {
    const asFile = file instanceof File ? file : new File([file], "photo", { type: file.type || "image/jpeg" });
    const blob = await compressImageFile(asFile, THUMB_MAX_EDGE, THUMB_QUALITY, "image/webp");
    // compressImageFile hands back the original when this browser can't draw it: no point storing that.
    return blob === asFile ? null : blob;
  } catch {
    return null;
  }
}

/**
 * Upload the small copy of a photo just uploaded to `bucket` at `path`. Never throws and never
 * blocks a save for long: a missing small copy only means the full photo is shown.
 */
export async function uploadPhotoThumb(bucket: ThumbBucket, path: string, source: Blob): Promise<boolean> {
  try {
    if (!/\.(jpe?g|png|webp)$/i.test(path) || path.endsWith(THUMB_SUFFIX)) return false;
    const blob = await makeThumbBlob(source);
    if (!blob) return false;
    const { error } = await supabase.storage.from(bucket).upload(thumbPathFor(path), blob, {
      contentType: blob.type || "image/webp",
      // Photo file names never repeat, so phones and the CDN may keep the small copy for a year.
      cacheControl: "31536000",
      upsert: false,
    });
    return !error || /already exists|duplicate/i.test(error.message || "");
  } catch {
    return false;
  }
}

/** Storage paths to delete with a photo: the photo and its small copy. */
export function withThumbPaths(paths: readonly string[]): string[] {
  const out: string[] = [];
  for (const p of paths) {
    if (!p) continue;
    out.push(p);
    if (/\.(jpe?g|png|webp)$/i.test(p) && !p.endsWith(THUMB_SUFFIX)) out.push(thumbPathFor(p));
  }
  return out;
}

export type ThumbBackfillProgress = { total: number; done: number; made: number; skipped: number; failed: number };

async function pagedColumn(table: string, column: string, orgId: string): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from(table as never)
      .select(`id, ${column}`)
      .eq("organization_id", orgId)
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    for (const r of rows) out.push(r[column]);
    if (rows.length < 1000) break;
  }
  return out;
}

/** Every product / website photo of one shop that lives in our photo buckets. */
export async function listShopPhotoUrls(orgId: string): Promise<string[]> {
  const columns = await Promise.all([
    pagedColumn("products", "image_url", orgId),
    pagedColumn("product_images", "image_url", orgId),
    pagedColumn("product_color_images", "image_url", orgId).catch(() => []),
    pagedColumn("website_products", "photo_urls", orgId).catch(() => []),
  ]);
  const urls = new Set<string>();
  for (const value of columns.flat()) {
    for (const u of Array.isArray(value) ? value : [value]) {
      const ref = typeof u === "string" ? photoStorageRef(u) : null;
      // Storage rules let a shop write only under its own folder.
      if (ref && ref.path.startsWith(`${orgId}/`)) urls.add(u as string);
    }
  }
  return [...urls];
}

/**
 * "Make small photos": add the small copy to this shop's older photos (uploaded before small
 * copies existed). Photos that already have one are skipped, so it is safe to run again.
 */
export async function makeMissingShopThumbs(
  orgId: string,
  onProgress?: (p: ThumbBackfillProgress) => void,
  urls?: string[],
): Promise<ThumbBackfillProgress> {
  const list = urls ?? (await listShopPhotoUrls(orgId));
  const p: ThumbBackfillProgress = { total: list.length, done: 0, made: 0, skipped: 0, failed: 0 };
  onProgress?.({ ...p });
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const url = list[next++];
      const ref = photoStorageRef(url);
      try {
        if (!ref) {
          p.skipped += 1;
        } else {
          const head = await fetch(thumbUrlFor(url), { method: "HEAD", cache: "no-store" });
          if (head.ok) {
            p.skipped += 1;
          } else {
            const res = await fetch(url, { cache: "no-store" });
            if (!res.ok) throw new Error(`photo ${res.status}`);
            const ok = await uploadPhotoThumb(ref.bucket, ref.path, await res.blob());
            if (ok) p.made += 1;
            else p.failed += 1;
          }
        }
      } catch {
        p.failed += 1;
      }
      p.done += 1;
      onProgress?.({ ...p });
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return p;
}
