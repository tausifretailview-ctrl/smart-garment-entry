import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { refreshOrgSettingsCache } from "@/hooks/useSettings";
import { PINE_LABS_SETTINGS_QUERY_HEAD } from "@/hooks/usePineLabsCollect";
import { mergeOrgSaleSettings } from "@/lib/data/orgSettingsRow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsField, SettingsGrid, SettingsSection, SettingsToggle } from "@/components/settings/settingsLayout";
import {
  EMPTY_PINE_LABS_SETTINGS,
  fetchPineLabsSettings,
  fetchPineLabsTokenSaved,
  pineLabsMachines,
  readDevicePineLabsMachine,
  saveDevicePineLabsMachine,
  savePineLabsSettings,
  savePineLabsToken,
  type PineLabsSettings,
} from "@/lib/data/pineLabsTerminal";

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 15);

/**
 * Settings → Payment → Pine Labs card machine: the shop's Merchant ID, Store ID, machine (Client /
 * POS) ID and Security Token. With it on, POS Card / UPI send the amount to the machine and save
 * the bill when the machine approves.
 */
export function PineLabsSettingsCard() {
  const { currentOrganization, organizationRole } = useOrganization();
  const { user } = useAuth();
  const orgId = currentOrganization?.id;
  const isAdmin = organizationRole === "admin";
  const queryClient = useQueryClient();

  const settingsQ = useQuery({
    queryKey: [PINE_LABS_SETTINGS_QUERY_HEAD, orgId, "form"],
    enabled: !!orgId,
    staleTime: 0,
    retry: false,
    queryFn: () => fetchPineLabsSettings(supabase as never, orgId!),
  });
  const tokenQ = useQuery({
    queryKey: ["pine-labs-token-saved", orgId],
    enabled: !!orgId && settingsQ.data?.missingSql === false,
    staleTime: 0,
    queryFn: () => fetchPineLabsTokenSaved(supabase as never, orgId!),
  });

  const [form, setForm] = useState<PineLabsSettings>(EMPTY_PINE_LABS_SETTINGS);
  const [token, setToken] = useState("");
  const [deviceMachine, setDeviceMachine] = useState("");

  useEffect(() => {
    if (!settingsQ.data || !orgId) return;
    const s = settingsQ.data.settings ?? EMPTY_PINE_LABS_SETTINGS;
    setForm(s);
    setDeviceMachine(readDevicePineLabsMachine(orgId, s));
  }, [settingsQ.data, orgId]);

  const patch = (p: Partial<PineLabsSettings>) => setForm((prev) => ({ ...prev, ...p }));
  const tokenSaved = tokenQ.data === true;
  const machines = pineLabsMachines(form);

  const save = useMutation({
    mutationFn: async () => {
      if (!orgId) return;
      if (form.enabled && (!form.merchant_id || !form.store_id)) throw new Error("Enter the Merchant ID and Store ID to switch the machine on");
      if (form.enabled && !tokenSaved && !token.trim()) throw new Error("Enter the Security Token Pine Labs gave you");
      await savePineLabsSettings(supabase as never, orgId, form, user?.id);
      if (token.trim()) await savePineLabsToken(supabase as never, orgId, token.trim());
      // POS reads this flag from the shop's cached settings, so shops without a machine ask nothing.
      await mergeOrgSaleSettings(orgId, { pine_labs_enabled: form.enabled });
      saveDevicePineLabsMachine(orgId, deviceMachine);
    },
    onSuccess: () => {
      toast.success(form.enabled ? "Pine Labs card machine saved and switched on" : "Pine Labs card machine saved (switched off)");
      setToken("");
      void queryClient.invalidateQueries({ queryKey: [PINE_LABS_SETTINGS_QUERY_HEAD] });
      void queryClient.invalidateQueries({ queryKey: ["pine-labs-token-saved"] });
      void refreshOrgSettingsCache(queryClient, orgId);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <SettingsSection
      className="mt-3"
      title="Pine Labs card machine"
      subtitle="POS Card / UPI: the amount goes to the machine and the bill saves when the payment is approved"
      icon={CreditCard}
      tone="emerald"
    >
      <div className="space-y-3 p-4" data-testid="pine-labs-settings">
        {settingsQ.isLoading ? (
          <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
        ) : settingsQ.data?.missingSql ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            The Pine Labs card machine needs SQL 92 in Supabase. Run it once, then reload this page.
          </p>
        ) : settingsQ.error ? (
          <p className="text-sm text-red-600">{(settingsQ.error as Error).message}</p>
        ) : !isAdmin ? (
          <p className="text-sm text-slate-600">
            {form.enabled ? "The Pine Labs card machine is switched on for this shop." : "The Pine Labs card machine is not switched on."} Only
            the shop admin can change this.
          </p>
        ) : (
          <>
            <SettingsToggle
              id="pine_labs_enabled"
              label="Use the Pine Labs card machine in POS"
              description="Card (F3) and UPI (F2) send the bill amount to the machine. The bill is saved when the machine approves the payment."
              checked={form.enabled}
              onCheckedChange={(v) => patch({ enabled: v === true })}
            />
            <SettingsGrid cols={4} className="p-0">
              <SettingsField label="Mode" htmlFor="pine_labs_environment" help="Test (UAT) until Pine Labs confirms your live credentials.">
                <select
                  id="pine_labs_environment"
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={form.environment}
                  onChange={(e) => patch({ environment: e.target.value === "production" ? "production" : "uat" })}
                >
                  <option value="uat">Test (UAT)</option>
                  <option value="production">Live</option>
                </select>
              </SettingsField>
              <SettingsField label="Merchant ID" htmlFor="pine_labs_merchant_id" required>
                <Input id="pine_labs_merchant_id" inputMode="numeric" className="font-mono" value={form.merchant_id} onChange={(e) => patch({ merchant_id: digits(e.target.value) })} placeholder="e.g. 665500" />
              </SettingsField>
              <SettingsField label="Store ID" htmlFor="pine_labs_store_id" required>
                <Input id="pine_labs_store_id" inputMode="numeric" className="font-mono" value={form.store_id} onChange={(e) => patch({ store_id: digits(e.target.value) })} placeholder="e.g. 1064120" />
              </SettingsField>
              <SettingsField label="Machine POS ID (Client ID)" htmlFor="pine_labs_client_id" help="Shown on the machine as POS ID.">
                <Input id="pine_labs_client_id" inputMode="numeric" className="font-mono" value={form.client_id} onChange={(e) => patch({ client_id: digits(e.target.value) })} placeholder="e.g. 2166993" />
              </SettingsField>
              <SettingsField
                label="Security Token"
                htmlFor="pine_labs_token"
                span={2}
                help={tokenSaved ? "A token is saved. Type a new one only to replace it. It is never shown again." : "Given by Pine Labs with the cloud integration. Stored on the server; it is never shown again."}
              >
                <Input
                  id="pine_labs_token"
                  type="password"
                  autoComplete="new-password"
                  className="no-uppercase font-mono"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={tokenSaved ? "•••••••• saved" : "Paste the Security Token"}
                />
              </SettingsField>
              <SettingsField label="Cancel if not paid in (minutes)" htmlFor="pine_labs_auto_cancel" help="The machine drops an unpaid bill after this long.">
                <Input
                  id="pine_labs_auto_cancel"
                  type="number"
                  min={1}
                  max={60}
                  value={form.auto_cancel_minutes}
                  onChange={(e) => patch({ auto_cancel_minutes: Math.min(60, Math.max(1, parseInt(e.target.value) || 5)) })}
                />
              </SettingsField>
            </SettingsGrid>

            <div className="rounded-lg border border-slate-200 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[13px] font-semibold text-slate-700">More machines in this shop (optional)</span>
                <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => patch({ terminals: [...form.terminals, { name: "", client_id: "" }] })}>
                  <Plus className="h-3.5 w-3.5" /> Add machine
                </Button>
              </div>
              {form.terminals.length === 0 ? (
                <p className="text-xs text-slate-500">One machine: nothing to add. For a second counter, add its name and POS ID.</p>
              ) : (
                <div className="space-y-2">
                  {form.terminals.map((t, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input
                        aria-label={`Machine ${i + 1} name`}
                        className="h-8 max-w-[14rem]"
                        value={t.name}
                        placeholder="e.g. Counter 2"
                        onChange={(e) => patch({ terminals: form.terminals.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                      />
                      <Input
                        aria-label={`Machine ${i + 1} POS ID`}
                        className="h-8 max-w-[12rem] font-mono"
                        inputMode="numeric"
                        value={t.client_id}
                        placeholder="POS ID"
                        onChange={(e) => patch({ terminals: form.terminals.map((x, j) => (j === i ? { ...x, client_id: digits(e.target.value) } : x)) })}
                      />
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-red-600" aria-label={`Remove machine ${i + 1}`} onClick={() => patch({ terminals: form.terminals.filter((_, j) => j !== i) })}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              {machines.length > 1 ? (
                <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold text-slate-700">This computer uses</span>
                  <select
                    aria-label="This computer's machine"
                    className="h-8 rounded-md border bg-background px-2 text-sm"
                    value={deviceMachine}
                    onChange={(e) => setDeviceMachine(e.target.value)}
                  >
                    {machines.map((m) => (
                      <option key={m.client_id} value={m.client_id}>
                        {m.name || "Machine"} ({m.client_id})
                      </option>
                    ))}
                  </select>
                  <span className="text-xs text-slate-500">Saved on this computer only.</span>
                </label>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => save.mutate()} disabled={save.isPending} className="gap-1.5" data-testid="pine-labs-save">
                {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save card machine
              </Button>
              <span className="text-xs text-slate-500">
                Ask Pine Labs to enable Cloud Based Integration for your merchant and share the Security Token.
              </span>
            </div>
          </>
        )}
      </div>
    </SettingsSection>
  );
}
