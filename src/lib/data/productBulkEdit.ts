import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches, ID_BATCH_SIZE } from "@/lib/data/fetchInIdBatches";
import { groupByColumns, type BulkEditPlanRow, type BulkEditProduct } from "@/utils/productBulkEditPlan";

/** The selected products as they are now (live ones of this shop). */
export async function fetchProductsForBulkEdit(organizationId: string, productIds: string[]): Promise<BulkEditProduct[]> {
  return fetchInIdBatches<BulkEditProduct>(productIds, (batch) =>
    supabase
      .from("products")
      .select("id, product_name, brand, category, style, size_group_id, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent, status")
      .eq("organization_id", organizationId)
      .in("id", batch)
      .is("deleted_at", null)
      .order("id") as never,
  );
}

export type BulkEditSaveResult = {
  updated: number;
  failed: Array<{ id: string; name: string; message: string }>;
};

const friendly = (error: unknown): string => {
  const e = error as { code?: string; message?: string } | null;
  if (e?.code === "23505") return "A product with this name already exists";
  return e?.message || "Could not save";
};

/**
 * Write each product's new columns. Products with the same new values go 200 per request; a
 * request that fails (e.g. a name that already exists) is tried one product at a time so only the
 * products that really clash are left out.
 */
export async function saveBulkProductEdit(
  organizationId: string,
  rows: ReadonlyArray<Pick<BulkEditPlanRow, "id" | "name" | "columns">>,
): Promise<BulkEditSaveResult> {
  const nameById = new Map(rows.map((r) => [r.id, r.name]));
  const result: BulkEditSaveResult = { updated: 0, failed: [] };
  const write = async (ids: string[], columns: Record<string, unknown>) => {
    const { data, error } = await supabase
      .from("products")
      .update({ ...columns, updated_at: new Date().toISOString() } as never)
      .eq("organization_id", organizationId)
      .in("id", ids)
      .is("deleted_at", null)
      .select("id");
    if (error) throw error;
    return data?.length ?? 0;
  };
  const groups = groupByColumns(rows);
  const jobs: Array<{ ids: string[]; columns: Record<string, unknown> }> = [];
  for (const g of groups) {
    for (let i = 0; i < g.ids.length; i += ID_BATCH_SIZE) jobs.push({ ids: g.ids.slice(i, i + ID_BATCH_SIZE), columns: g.columns });
  }
  const runJob = async (job: { ids: string[]; columns: Record<string, unknown> }) => {
    try {
      result.updated += await write(job.ids, job.columns);
    } catch (error) {
      if (job.ids.length === 1) {
        result.failed.push({ id: job.ids[0], name: nameById.get(job.ids[0]) ?? "", message: friendly(error) });
        return;
      }
      for (const id of job.ids) await runJob({ ids: [id], columns: job.columns });
    }
  };
  // A few requests at a time: renames with Find & Replace give each product its own new name.
  const CONCURRENCY = 6;
  for (let i = 0; i < jobs.length; i += CONCURRENCY) {
    await Promise.all(jobs.slice(i, i + CONCURRENCY).map(runJob));
  }
  return result;
}

/** Undo: put back the values the products had before (only the columns that were changed). */
export async function undoBulkProductEdit(
  organizationId: string,
  rows: ReadonlyArray<Pick<BulkEditPlanRow, "id" | "name" | "previous">>,
  savedIds: ReadonlySet<string>,
): Promise<BulkEditSaveResult> {
  return saveBulkProductEdit(
    organizationId,
    rows.filter((r) => savedIds.has(r.id)).map((r) => ({ id: r.id, name: r.name, columns: r.previous })),
  );
}
