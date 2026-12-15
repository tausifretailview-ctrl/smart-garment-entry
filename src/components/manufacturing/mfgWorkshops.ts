import { useQuery } from "@tanstack/react-query";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { db } from "@/components/manufacturing/mfgData";
import type { WorkshopEntryType, WorkshopInput, WorkshopStockRow } from "@/utils/mfgWorkshop";

/** Workshop Master row (SQL 184): an outside unit that takes fabric and gives ready-made pieces. */
export interface MfgWorkshop extends WorkshopInput {
  id: string;
  created_at: string;
}

/** One line of the workshop book. qty is metres, or pieces on `ready` rows. */
export interface WorkshopEntry {
  id: string;
  workshop_id: string;
  entry_type: WorkshopEntryType;
  entry_date: string;
  group_id: string;
  variant_id: string;
  qty: number;
  rate: number;
  job_rate: number;
  challan_no: string | null;
  notes: string | null;
  cancelled_at: string | null;
  created_at: string;
  variant: {
    size: string | null;
    color: string | null;
    barcode: string | null;
    product: { product_name: string; uom: string | null } | null;
  } | null;
}

export const workshopsKey = (orgId?: string) => ["mfg-workshops", orgId];
export const workshopStockKey = (orgId?: string) => ["mfg-workshop-stock", orgId];
export const workshopEntriesKey = (orgId?: string) => ["mfg-workshop-entries", orgId];

/** True when SQL 184 / 185 are not run yet on this database (table or function missing). */
export function isMissingWorkshopSetup(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code === "PGRST205" || e.code === "PGRST202" || e.code === "42P01" || e.code === "42883") return true;
  return /mfg_workshop/i.test(e.message || "") && /(does not exist|could not find|schema cache)/i.test(e.message || "");
}

export const WORKSHOP_SETUP_NOTE =
  "Workshops are not set up on this database yet. Run SQL 184 and then SQL 185 once, then open this page again.";

const WORKSHOP_SELECT = "id, name, contact_person, phone, address, gstin, notes, active, created_at";

export function useMfgWorkshops(orgId?: string) {
  return useQuery({
    queryKey: workshopsKey(orgId),
    enabled: !!orgId,
    retry: false,
    queryFn: async (): Promise<MfgWorkshop[]> => {
      const { data, error } = await db
        .from("mfg_workshops")
        .select(WORKSHOP_SELECT)
        .eq("organization_id", orgId)
        .order("name", { ascending: true })
        .limit(1000);
      if (error) throw error;
      return (data || []) as MfgWorkshop[];
    },
  });
}

/** Totals per workshop and every fabric a workshop still holds. */
export function useWorkshopStock(orgId?: string, enabled = true) {
  return useQuery({
    queryKey: workshopStockKey(orgId),
    enabled: !!orgId && enabled,
    retry: false,
    queryFn: (): Promise<WorkshopStockRow[]> =>
      fetchAllRows<WorkshopStockRow>(() => db.rpc("get_mfg_workshop_stock", { p_organization_id: orgId })),
  });
}

/** The latest 300 lines of the workshop book, newest first. */
export function useWorkshopEntries(orgId?: string, enabled = true) {
  return useQuery({
    queryKey: workshopEntriesKey(orgId),
    enabled: !!orgId && enabled,
    retry: false,
    queryFn: async (): Promise<WorkshopEntry[]> => {
      const { data, error } = await db
        .from("mfg_workshop_entries")
        .select(
          "id, workshop_id, entry_type, entry_date, group_id, variant_id, qty, rate, job_rate, challan_no, notes, cancelled_at, created_at, " +
            "variant:product_variants(size, color, barcode, product:products(product_name, uom))",
        )
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .limit(300);
      if (error) throw error;
      return (data || []) as WorkshopEntry[];
    },
  });
}

export async function addWorkshop(orgId: string, input: WorkshopInput): Promise<void> {
  const { error } = await db.from("mfg_workshops").insert({ organization_id: orgId, ...input });
  if (error) throw error;
}

export async function updateWorkshop(orgId: string, id: string, input: WorkshopInput): Promise<void> {
  const { error } = await db.from("mfg_workshops").update(input).eq("id", id).eq("organization_id", orgId);
  if (error) throw error;
}

export async function removeWorkshop(orgId: string, id: string): Promise<void> {
  const { error } = await db.from("mfg_workshops").delete().eq("id", id).eq("organization_id", orgId);
  if (error) throw error;
}

/** The database's own words for a refused save, or a plain line for the usual clashes. */
export function workshopErrorText(error: unknown): string {
  const e = error as { code?: string; message?: string } | null;
  if (e?.code === "23505") return "A workshop with this name is already in the list";
  if (e?.code === "23503") return "This workshop has fabric or ready stock entries. Mark it not active instead.";
  if (isMissingWorkshopSetup(e)) return WORKSHOP_SETUP_NOTE;
  return e?.message || "Could not save. Please try again.";
}
