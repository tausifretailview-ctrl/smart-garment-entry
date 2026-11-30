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
