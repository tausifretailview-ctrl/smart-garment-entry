// Weekly offsite copy of each shop's latest nightly backup to Cloudflare R2 (S3 API).
// Pure helpers here so they can be unit-tested without Deno.

export const OFFSITE_MAX_BACKUP_AGE_DAYS = 8;

export type OffsiteR2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
};

/** Reads the four R2 secrets; returns the names that are missing instead when any is unset. */
export function readR2Config(
  env: (name: string) => string | undefined,
): { config: OffsiteR2Config | null; missing: string[] } {
  const names = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const;
  const values = names.map((n) => (env(n) ?? "").trim());
  const missing = names.filter((_, i) => !values[i]);
  if (missing.length) return { config: null, missing: [...missing] };
  const [accountId, accessKeyId, secretAccessKey, bucket] = values;
  return { config: { accountId, accessKeyId, secretAccessKey, bucket }, missing: [] };
}

/** Folder-safe shop name: letters, digits and dashes only, at most 40 characters. */
export function safeShopName(name: string | null | undefined): string {
  const cleaned = (name ?? "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return cleaned || "shop";
}

/**
 * Where a shop's copy goes in the bucket: weekly/2026-12-27/SM-HAIR_<orgId>_2026-12-26.json.gz
 * One folder per weekly run, so an R2 lifecycle rule can expire whole weeks.
 */
export function offsiteObjectKey(opts: {
  runDate: string;
  orgId: string;
  orgName: string | null | undefined;
  storagePath: string;
}): string {
  const file = opts.storagePath.split("/").pop() || "backup.json";
  return `weekly/${opts.runDate}/${safeShopName(opts.orgName)}_${opts.orgId}_${file}`;
}

/** R2 S3 endpoint for one object; each key segment is URL-encoded. */
export function r2ObjectUrl(config: OffsiteR2Config, key: string): string {
  const path = key.split("/").map(encodeURIComponent).join("/");
  return `https://${config.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(config.bucket)}/${path}`;
}

/** True when a completed backup is recent enough to be this week's copy. */
export function isRecentBackup(completedAt: string | null | undefined, now: Date): boolean {
  if (!completedAt) return false;
  const t = new Date(completedAt).getTime();
  if (!Number.isFinite(t)) return false;
  return now.getTime() - t <= OFFSITE_MAX_BACKUP_AGE_DAYS * 24 * 60 * 60 * 1000;
}
