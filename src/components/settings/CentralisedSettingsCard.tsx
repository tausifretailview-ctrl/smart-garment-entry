import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Crown, Loader2, Network, Save, Store, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useGroupShops } from "@/hooks/useGroupShops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SettingsSection, SettingsToggle } from "@/components/settings/settingsLayout";
import { CommonWhatsAppSwitch, ORG_GROUP_WHATSAPP_QUERY_HEAD } from "@/components/settings/CommonWhatsAppSwitch";
import { NoPointsShopsPicker } from "@/components/settings/NoPointsShopsPicker";
import { CommonBarcodeSeriesSwitch } from "@/components/settings/CommonBarcodeSeriesSwitch";
import { CommonStockSwitch } from "@/components/settings/CommonStockSwitch";
import { CommonProductsSwitch } from "@/components/settings/CommonProductsSwitch";
import {
  ORG_GROUP_FEATURES,
  OrgGroupSqlMissing,
  deleteOrgGroup,
  describeOrgGroupSync,
  fetchOrgGroup,
  newlyOnFeatures,
  saveOrgGroup,
  type OrgGroupFeature,
} from "@/lib/data/orgGroup";

type Features = Record<OrgGroupFeature, boolean>;
const NO_FEATURES: Features = { share_customers: false, share_suppliers: false, share_points: false };

/** Settings → Company Profile: the owner groups their shops and switches on common features. */
export function CentralisedSettingsCard() {
  const { currentOrganization, organizationRole } = useOrganization();
  const org = currentOrganization;
  const isAdmin = organizationRole === "admin";
  const queryClient = useQueryClient();
  const siblings = useGroupShops(isAdmin);

  const groupQuery = useQuery({
    queryKey: ["org-group", org?.id],
    enabled: !!org?.id,
    staleTime: 60_000,
    retry: false,
    queryFn: () => fetchOrgGroup(supabase as never, org!.id),
  });
  const group = groupQuery.data ?? null;
  const sqlMissing = groupQuery.error instanceof OrgGroupSqlMissing;

  const [name, setName] = useState("");
  const [shopIds, setShopIds] = useState<string[]>([]);
  const [features, setFeatures] = useState<Features>(NO_FEATURES);
  const [confirmSave, setConfirmSave] = useState<OrgGroupFeature[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Form follows the saved group (and resets when the shop changes).
  useEffect(() => {
    if (groupQuery.isLoading) return;
    if (group) {
      setName(group.name);
      setShopIds(group.shops.map((s) => s.id));
      setFeatures({ share_customers: group.share_customers, share_suppliers: group.share_suppliers, share_points: group.share_points });
    } else {
      setName(org?.name ?? "");
      setShopIds(org?.id ? [org.id] : []);
      setFeatures(NO_FEATURES);
    }
  }, [group, groupQuery.isLoading, org?.id, org?.name]);

  const mainId = group?.main_organization_id ?? org?.id ?? "";

  /** Shops that can be in the group: the group's own shops, then this login's other admin shops. */
  const shopChoices = useMemo(() => {
    const out: { id: string; name: string; inGroup: boolean }[] = [];
    const seen = new Set<string>();
    for (const s of group?.shops ?? []) {
      seen.add(s.id);
      out.push({ id: s.id, name: s.name, inGroup: true });
    }
    for (const s of siblings) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push({ id: s.id, name: s.name, inGroup: false });
    }
    if (org?.id && !seen.has(org.id)) out.unshift({ id: org.id, name: org.name, inGroup: false });
    return out.sort((a, b) => Number(b.id === mainId) - Number(a.id === mainId));
  }, [group, siblings, org?.id, org?.name, mainId]);

  const saveMutation = useMutation({
    mutationFn: () =>
      saveOrgGroup(supabase as never, { organizationId: mainId || org!.id, name, shopIds, ...features }),
    onSuccess: ({ sync }) => {
      toast.success(`Centralised settings saved. ${describeOrgGroupSync(sync)}.`);
      void queryClient.invalidateQueries({ queryKey: ["org-group"] });
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      // A shop added or removed changes who sends through the common WhatsApp.
      void queryClient.invalidateQueries({ queryKey: [ORG_GROUP_WHATSAPP_QUERY_HEAD] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteOrgGroup(supabase as never, org!.id),
    onSuccess: () => {
      toast.success("Shop group deleted. Customers, suppliers and points stay as they are.");
      void queryClient.invalidateQueries({ queryKey: ["org-group"] });
      // Common WhatsApp ends with the group: the shops' WhatsApp pages change too.
      void queryClient.invalidateQueries({ queryKey: [ORG_GROUP_WHATSAPP_QUERY_HEAD] });
      void queryClient.invalidateQueries({ queryKey: ["whatsapp-api-settings"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleShop = (id: string, on: boolean) =>
    setShopIds((prev) => (on ? Array.from(new Set([...prev, id])) : prev.filter((x) => x !== id)));

  const onSave = () => {
    if (!name.trim()) {
      toast.error("Give the group a name");
      return;
    }
    if (shopIds.filter((id) => id !== mainId).length === 0) {
      toast.error("Pick at least one other shop");
      return;
    }
    const added = shopIds.some((id) => !group?.shops.some((s) => s.id === id));
    const merging = newlyOnFeatures(group, features);
    const mergingForNewShops = added ? ORG_GROUP_FEATURES.map((f) => f.key).filter((k) => features[k]) : [];
    const toConfirm = Array.from(new Set([...merging, ...mergingForNewShops]));
    if (toConfirm.length) setConfirmSave(toConfirm);
    else saveMutation.mutate();
  };

  const busy = saveMutation.isPending || deleteMutation.isPending;
  const featureLabel = (k: OrgGroupFeature) => ORG_GROUP_FEATURES.find((f) => f.key === k)?.label ?? k;

  return (
    <SettingsSection
      className="mt-3"
      title="Centralised settings"
      subtitle="One owner, several shops: common customers, suppliers, loyalty points, products and stock"
      icon={Network}
      tone="violet"
      action={
        group ? (
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700" data-testid="org-group-status">
            {group.shops.length} shops linked
          </span>
        ) : null
      }
    >
      <div className="p-4 space-y-4" data-testid="centralised-settings">
        {groupQuery.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : sqlMissing ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Centralised settings need SQL 84 in Supabase. Run it once, then reload this page.
          </p>
        ) : groupQuery.error ? (
          <p className="text-sm text-red-600">{(groupQuery.error as Error).message}</p>
        ) : !isAdmin ? (
          group ? (
            <div className="text-sm text-slate-700 space-y-1">
              <p>
                This shop is in <b>{group.name}</b> with {group.shops.filter((s) => s.id !== org?.id).map((s) => s.name).join(", ")}.
              </p>
              <p className="text-slate-500">
                Common: {ORG_GROUP_FEATURES.filter((f) => group[f.key]).map((f) => f.label.toLowerCase()).join(", ") || "nothing yet"}.
              </p>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Only the owner (admin in every shop) can set this up.</p>
          )
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] gap-4">
              <div className="space-y-1.5">
                <label htmlFor="org-group-name" className="text-[13px] font-semibold text-slate-700">
                  Group name
                </label>
                <Input
                  id="org-group-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Patel R Choice"
                  disabled={busy}
                />
              </div>
              <div className="space-y-1.5 min-w-0">
                <span className="text-[13px] font-semibold text-slate-700">Shops in the group</span>
                {shopChoices.length <= 1 ? (
                  <p className="text-sm text-slate-500">
                    No other shops found. You must be admin in the other shops with this same login.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2" data-testid="org-group-shops">
                    {shopChoices.map((s) => {
                      const isMain = s.id === mainId;
                      const checked = isMain || shopIds.includes(s.id);
                      return (
                        <label
                          key={s.id}
                          className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm cursor-pointer ${
                            checked ? "border-violet-300 bg-violet-50 text-violet-900" : "border-slate-200 bg-white text-slate-700"
                          }`}
                        >
                          <Checkbox
                            checked={checked}
                            disabled={isMain || busy}
                            onCheckedChange={(v) => toggleShop(s.id, v === true)}
                            aria-label={s.name}
                          />
                          {isMain ? <Crown className="h-3.5 w-3.5 text-amber-500" /> : <Store className="h-3.5 w-3.5 text-slate-400" />}
                          <span className="font-medium">{s.name}</span>
                          {isMain ? <span className="text-[10px] font-bold uppercase text-amber-700">Main</span> : null}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2" data-testid="org-group-features">
              {ORG_GROUP_FEATURES.map((f) => (
                <SettingsToggle
                  key={f.key}
                  id={`org-group-${f.key}`}
                  label={f.label}
                  description={f.help}
                  checked={features[f.key]}
                  onCheckedChange={(v) => setFeatures((prev) => ({ ...prev, [f.key]: v === true }))}
                  disabled={busy}
                />
              ))}
            </div>

            {/* One WhatsApp login for the whole group (SQL 106): saved at once, not with the button below. */}
            {group && org?.id ? <CommonWhatsAppSwitch organizationId={org.id} disabled={busy} /> : null}

            {/* One barcode series for the whole group (SQL 175): saved at once, not with the button below. */}
            {group && org?.id ? <CommonBarcodeSeriesSwitch organizationId={org.id} disabled={busy} /> : null}

            {/* One product master, stock per shop (SQL 231): saved at once, not with the button below. */}
            {group && org?.id ? <CommonProductsSwitch organizationId={org.id} disabled={busy} /> : null}

            {/* One stock for the whole group (SQL 213): saved at once, not with the button below. */}
            {group && org?.id ? <CommonStockSwitch organizationId={org.id} disabled={busy} /> : null}

            {/* Points: shops of the group whose bills earn nothing. Saved at once, shop by shop. */}
            {group ? <NoPointsShopsPicker shops={group.shops} disabled={busy} /> : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={onSave} disabled={busy || shopChoices.length <= 1} className="gap-1.5">
                {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {group ? "Save centralised settings" : "Create shop group"}
              </Button>
              {group ? (
                <Button variant="outline" onClick={() => setConfirmDelete(true)} disabled={busy} className="gap-1.5 text-red-600">
                  <Trash2 className="h-4 w-4" /> Delete group
                </Button>
              ) : null}
              <span className="text-xs text-slate-500">
                Dues, bills and stock stay in each shop. Deleting a customer is not copied.
              </span>
            </div>
          </>
        )}
      </div>

      <AlertDialog open={confirmSave !== null} onOpenChange={(o) => !o && setConfirmSave(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Join the shops' data?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>Switching on {(confirmSave ?? []).map(featureLabel).join(", ").toLowerCase()} for these shops:</p>
                <ul className="list-disc pl-5 space-y-1">
                  {confirmSave?.includes("share_customers") ? (
                    <li>Every customer with a mobile number is copied to the shops that do not have them (dues 0).</li>
                  ) : null}
                  {confirmSave?.includes("share_suppliers") ? (
                    <li>Every supplier with a GSTIN or mobile is copied to the shops that do not have them (dues 0).</li>
                  ) : null}
                  {confirmSave?.includes("share_points") ? (
                    <li>A customer's points in each shop are added together into one balance. This cannot be split again.</li>
                  ) : null}
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmSave(null);
                saveMutation.mutate();
              }}
            >
              Yes, save
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the shop group?</AlertDialogTitle>
            <AlertDialogDescription>
              Shops stop sharing from now on. Customers, suppliers and points already copied stay in every shop.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmDelete(false);
                deleteMutation.mutate();
              }}
              className="bg-red-600 hover:bg-red-700"
            >
              Delete group
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}
