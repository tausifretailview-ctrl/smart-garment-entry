import { supabase } from "@/integrations/supabase/client";
import { normalizeBulkPhone, type BulkContact } from "@/utils/bulkWhatsAppContacts";

const BATCH = 1000;
const MAX_CUSTOMERS = 20000;

export interface PickRow extends BulkContact {
  id: string;
  /** Every customer row with this number (the list keeps one row per number). */
  ids: string[];
}

/** Customers with a usable mobile number, one row per number (first name wins). */
export async function fetchCustomerContacts(organizationId: string): Promise<PickRow[]> {
  const byPhone = new Map<string, PickRow>();
  for (let from = 0; from < MAX_CUSTOMERS; from += BATCH) {
    const { data, error } = await supabase
      .from("customers")
      .select("id, customer_name, phone")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .not("phone", "is", null)
      .order("customer_name", { ascending: true })
      .range(from, from + BATCH - 1);
    if (error) throw error;
    for (const c of data ?? []) {
      const phone = normalizeBulkPhone(c.phone);
      if (!phone) continue;
      const row = byPhone.get(phone);
      if (row) row.ids.push(c.id);
      else byPhone.set(phone, { id: c.id, ids: [c.id], phone, name: c.customer_name?.trim() || null });
    }
    if (!data || data.length < BATCH) break;
  }
  return [...byPhone.values()];
}
