import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, Tag } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useGroupShops } from "@/hooks/useGroupShops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsSection } from "@/components/settings/settingsLayout";
import {
  normaliseShopShortName,
  readShopShortName,
  SHOP_SHORT_NAME_MAX,
  withShopShortName,
} from "@/lib/shopShortName";

type Row = { id: string; fullName: string; saved: string };

/** Writes one shop's short name into its settings, keeping every other key (read first). */
async function saveShortName(orgId: string, shortName: string): Promise<void> {
  const { data, error: readErr } = await supabase.from("organizations").select("settings").eq("id", orgId).maybeSingle();
  if (readErr) throw readErr;
  const next = withShopShortName(data?.settings, shortName);
  const { error } = await supabase.from("organizations").update({ settings: next as Json }).eq("id", orgId);
  if (error) throw error;
}

/**
 * Settings → Company → Shop short names (Patel R Choice, Dec 2026): "PATEL RCHOICE PRCAMEN"
 * becomes "PRCM" in the app's shop cards, switcher, title bar and lists. Bills, WhatsApp
 * messages and the website keep the full name. Admins only; one box per shop this login runs.
 */
export function ShopShortNamesCard() {
  const { currentOrganization, organizationRole, organizations, refetchOrganizations } = useOrganization();
  const isAdmin = organizationRole === "admin";
  const queryClient = useQueryClient();
  const groupShops = useGroupShops(isAdmin);

  const rows: Row[] = useMemo(() => {
    const byId = new Map(organizations.map((o) => [o.id, o]));
    const list =
      groupShops.length > 0
        ? groupShops.map((s) => ({ id: s.id, fullName: s.fullName ?? s.name }))
        : currentOrganization
          ? [{ id: currentOrganization.id, fullName: currentOrganization.name }]
          : [];
    return list.map((s) => ({ ...s, saved: readShopShortName(byId.get(s.id)?.settings) }));
  }, [groupShops, organizations, currentOrganization]);

  const [draft, setDraft] = useState<Record<string, string>>({});
  const savedKey = rows.map((r) => `${r.id}:${r.saved}`).join("|");
  useEffect(() => {
    setDraft(Object.fromEntries(rows.map((r) => [r.id, r.saved])));
    // Reset only when the saved names change, not on every render of the same rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  const changed = rows.filter((r) => normaliseShopShortName(draft[r.id] ?? "") !== r.saved);

  const save = useMutation({
    mutationFn: async () => {
      const failed: string[] = [];
      for (const r of changed) {
        try {
          await saveShortName(r.id, draft[r.id] ?? "");
        } catch {
          failed.push(r.fullName);
        }
      }
      return { saved: changed.length - failed.length, failed };
    },
    onSuccess: ({ saved, failed }) => {
      refetchOrganizations();
      void queryClient.invalidateQueries({ queryKey: ["group-shops"] });
      if (failed.length > 0) toast.error(`Could not save: ${failed.join(", ")}`);
      if (saved > 0) toast.success(saved === 1 ? "Short name saved" : `${saved} short names saved`);
    },
  });

  if (!isAdmin || rows.length === 0) return null;

  return (
    <SettingsSection
      className="mt-3"
      title="Shop short names"
      subtitle="Shown in the app instead of a long shop name: cards, switcher, title bar, lists"
      icon={Tag}
      tone="sky"
    >
      <div className="space-y-3 p-4" data-testid="shop-short-names">
        <div className="grid gap-2 sm:grid-cols-2">
          {rows.map((r) => (
            <label key={r.id} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700" title={r.fullName}>
                {r.fullName}
              </span>
              <Input
                value={draft[r.id] ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, [r.id]: e.target.value }))}
                maxLength={SHOP_SHORT_NAME_MAX}
                placeholder="e.g. PRCM"
                className="h-8 w-32"
                aria-label={`Short name for ${r.fullName}`}
                data-testid="shop-short-name-input"
              />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => save.mutate()} disabled={changed.length === 0 || save.isPending} className="gap-1.5">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Save short names
          </Button>
          <span className="text-xs text-slate-500">
            Blank = the full name. Bills, WhatsApp messages and the website keep the full name.
          </span>
        </div>
      </div>
    </SettingsSection>
  );
}
