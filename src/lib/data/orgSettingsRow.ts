import { supabase } from "@/integrations/supabase/client";

/**
 * The whole settings row of a shop: the one shared reader (useSettings, getOrgSettingsRow and
 * non-React code such as the WhatsApp caption). Kept free of React / context imports so plain
 * modules can use it. Throws on a failed read.
 */
export async function fetchOrgSettingsRow(orgId: string | undefined) {
  if (!orgId) return null;
  const { data, error } = await supabase
    .from('settings')
    .select('*')
    .eq('organization_id', orgId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

type WriteError = { message?: string } | null;

/**
 * The one shared writer of a shop's settings row: update the row `id`, or create the shop's row
 * when `id` is null. Throws when not saved, including when the database changed nothing: a login
 * that may not change that shop's settings matches no row and gets no error (RLS).
 */
export async function writeOrgSettingsRow(orgId: string, id: string | null, patch: Record<string, unknown>): Promise<void> {
  const table = supabase.from("settings") as unknown as {
    update: (row: Record<string, unknown>) => {
      eq: (c: string, v: string) => { select: (c: string) => PromiseLike<{ data: unknown[] | null; error: WriteError }> };
    };
    insert: (row: Record<string, unknown>) => PromiseLike<{ error: WriteError }>;
  };
  if (id) {
    const { data, error } = await table.update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select("id");
    if (error) throw new Error(error.message || "Not saved");
    if (!data || data.length === 0) throw new Error("Not saved: this login cannot change that shop's settings");
    return;
  }
  const { error } = await table.insert({ ...patch, organization_id: orgId });
  if (error) throw new Error(error.message || "Not saved");
}

/** Merge keys into a shop's sale_settings (read, then write the merged object). */
export async function mergeOrgSaleSettings(orgId: string, patch: Record<string, unknown>): Promise<void> {
  const row = (await fetchOrgSettingsRow(orgId)) as { id?: string; sale_settings?: unknown } | null;
  const current = row?.sale_settings && typeof row.sale_settings === "object" && !Array.isArray(row.sale_settings)
    ? (row.sale_settings as Record<string, unknown>)
    : {};
  await writeOrgSettingsRow(orgId, row?.id ?? null, { sale_settings: { ...current, ...patch } });
}
