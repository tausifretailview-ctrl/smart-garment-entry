// WappConnect staging PDFs ({orgId}/wappconnect/*.pdf in the invoice-pdfs bucket) are only
// needed while the gateway downloads them: the shopper receives the PDF file itself on
// WhatsApp, not a link. They were never deleted (2.6 GB by Dec 2026), so the nightly
// auto-backup run trims each shop's old copies.

export const WAPPCONNECT_PDF_RETENTION_DAYS = 30;
// Never act on a shorter window, whatever a caller passes: a queued or retried send may
// still need a recent copy.
export const WAPPCONNECT_PDF_MIN_RETENTION_DAYS = 7;
const PAGE_SIZE = 1000;
const MAX_PAGES_PER_RUN = 10;

type StorageFile = { name: string; created_at?: string | null; id?: string | null };

export type WappConnectPdfStorage = {
  storage: {
    from: (bucket: string) => {
      list: (
        path: string,
        opts: { limit: number; offset?: number; sortBy: { column: string; order: string } },
      ) => Promise<{ data: StorageFile[] | null; error: { message: string } | null }>;
      remove: (paths: string[]) => Promise<{ error: { message: string } | null }>;
    };
  };
};

/** Delete this shop's WappConnect PDF copies older than retentionDays. Best effort, never throws. */
export async function purgeOldWappConnectPdfs(
  supabase: WappConnectPdfStorage,
  organizationId: string,
  retentionDays = WAPPCONNECT_PDF_RETENTION_DAYS,
  now = Date.now(),
): Promise<{ files_deleted: number; error?: string }> {
  const days = Math.max(WAPPCONNECT_PDF_MIN_RETENTION_DAYS, Math.floor(Number(retentionDays) || 0));
  const org = String(organizationId || "").trim();
  if (!org || org.includes("/")) return { files_deleted: 0, error: "bad organization id" };
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  const folder = `${org}/wappconnect`;
  const bucket = supabase.storage.from("invoice-pdfs");
  let deleted = 0;

  try {
    for (let page = 0; page < MAX_PAGES_PER_RUN; page += 1) {
      // Oldest first; deleted files drop out of the list, so the next page starts at 0 again.
      const { data, error } = await bucket.list(folder, {
        limit: PAGE_SIZE,
        sortBy: { column: "created_at", order: "asc" },
      });
      if (error) return { files_deleted: deleted, error: error.message };
      const files = (data || []).filter((f) => f.id && f.name && f.created_at);
      const old = files.filter((f) => {
        const at = Date.parse(String(f.created_at));
        return Number.isFinite(at) && at < cutoff;
      });
      if (!old.length) break;
      const { error: removeError } = await bucket.remove(old.map((f) => `${folder}/${f.name}`));
      if (removeError) return { files_deleted: deleted, error: removeError.message };
      deleted += old.length;
      // The rest of this page is newer than the cutoff, so nothing older is left.
      if (old.length < files.length || files.length < PAGE_SIZE) break;
    }
  } catch (err) {
    return { files_deleted: deleted, error: err instanceof Error ? err.message : String(err) };
  }
  return { files_deleted: deleted };
}
