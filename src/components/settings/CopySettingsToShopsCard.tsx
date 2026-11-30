import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useGroupShops } from "@/hooks/useGroupShops";
import { Button } from "@/components/ui/button";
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
import { SettingsSection } from "@/components/settings/settingsLayout";
import { COPY_SECTIONS, copyShopSettings, type CopySectionId, type CopySettingsStore } from "@/lib/data/copyShopSettings";
import { fetchOrgSettingsRow } from "@/lib/data/orgSettingsRow";

/** Reads through the shared settings reader; one write per target shop (RLS: that shop's admin). */
const settingsStore: CopySettingsStore = {
  read: async (orgId) => (await fetchOrgSettingsRow(orgId)) as Awaited<ReturnType<CopySettingsStore["read"]>>,
  write: async (orgId, id, patch) => {
    const table = supabase.from("settings") as unknown as {
      update: (row: Record<string, unknown>) => {
        eq: (c: string, v: string) => { select: (c: string) => PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }> };
      };
      insert: (row: Record<string, unknown>) => PromiseLike<{ error: { message?: string } | null }>;
    };
    if (id) {
      // A shop where this login is not admin matches no row and returns no error (RLS).
      const { data, error } = await table.update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select("id");
      if (error) throw new Error(error.message || "Not saved");
      if (!data || data.length === 0) throw new Error("Not saved: this login is not admin of that shop");
      return;
    }
    const { error } = await table.insert({ ...patch, organization_id: orgId });
    if (error) throw new Error(error.message || "Not saved");
  },
};

/** Settings → Company: copy this shop's saved settings to the owner's other shops. */
export function CopySettingsToShopsCard() {
  const { currentOrganization, organizationRole } = useOrganization();
  const isAdmin = organizationRole === "admin";
  const shops = useGroupShops(isAdmin);
  const others = shops.filter((s) => s.id !== currentOrganization?.id);
  const queryClient = useQueryClient();
  const [sections, setSections] = useState<CopySectionId[]>([]);
  const [targets, setTargets] = useState<string[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const chosenTargets = targets ?? others.map((s) => s.id);

  const copy = useMutation({
    mutationFn: () => copyShopSettings(settingsStore, currentOrganization!.id, chosenTargets, sections),
    onSuccess: (results) => {
      const failed = results.filter((r) => !r.ok);
      const nameOf = (id: string) => others.find((s) => s.id === id)?.name ?? id;
      if (failed.length === 0) {
        toast.success(`Settings copied to ${results.length} shop${results.length === 1 ? "" : "s"}.`);
      } else {
        toast.error(`Not copied to ${failed.map((f) => nameOf(f.organizationId)).join(", ")}`, {
          description: failed.map((f) => `${nameOf(f.organizationId)}: ${f.error}`).join("\n"),
        });
      }
      void queryClient.invalidateQueries({ queryKey: ["org-settings"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!isAdmin || others.length === 0) return null;

  const toggle = <T,>(list: T[], item: T, on: boolean) => (on ? Array.from(new Set([...list, item])) : list.filter((x) => x !== item));
  const sectionLabel = (id: CopySectionId) => COPY_SECTIONS.find((s) => s.id === id)?.label ?? id;

  return (
    <SettingsSection
      className="mt-3"
      title="Copy settings to other shops"
      subtitle={`Send ${currentOrganization?.name ?? "this shop"}'s saved settings to your other shops`}
      icon={Copy}
      tone="sky"
    >
      <div className="space-y-4 p-4" data-testid="copy-settings-card">
        <div>
          <p className="mb-2 text-[13px] font-semibold text-slate-700">What to copy</p>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {COPY_SECTIONS.map((s) => (
              <label
                key={s.id}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
                  sections.includes(s.id) ? "border-sky-300 bg-sky-50" : "border-slate-200 bg-white"
                }`}
              >
                <Checkbox
                  checked={sections.includes(s.id)}
                  onCheckedChange={(v) => setSections((prev) => toggle(prev, s.id, v === true))}
                  aria-label={s.label}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-semibold text-slate-800">{s.label}</span>
                  <span className="block text-xs text-slate-500">{s.help}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 text-[13px] font-semibold text-slate-700">To these shops</p>
          <div className="flex flex-wrap gap-2" data-testid="copy-settings-shops">
            {others.map((s) => (
              <label
                key={s.id}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${
                  chosenTargets.includes(s.id) ? "border-sky-300 bg-sky-50" : "border-slate-200 bg-white"
                }`}
              >
                <Checkbox
                  checked={chosenTargets.includes(s.id)}
                  onCheckedChange={(v) => setTargets(toggle(chosenTargets, s.id, v === true))}
                  aria-label={s.name}
                />
                <span className="font-medium">{s.name}</span>
                <span className="text-xs text-slate-500">/{s.slug}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => setConfirm(true)}
            disabled={copy.isPending || sections.length === 0 || chosenTargets.length === 0}
            className="gap-1.5"
          >
            {copy.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />}
            Copy to {chosenTargets.length} shop{chosenTargets.length === 1 ? "" : "s"}
          </Button>
          <span className="text-xs text-slate-500">
            Copies what is saved: press Save Settings first. Branch code, bill-number series, counters, FSSAI, UPI and
            printer names stay as each shop has them.
          </span>
        </div>
      </div>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Copy settings?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>
                  <b>{sections.map(sectionLabel).join(", ")}</b> of {currentOrganization?.name} will replace the same
                  settings in:
                </p>
                <ul className="list-disc pl-5">
                  {others
                    .filter((s) => chosenTargets.includes(s.id))
                    .map((s) => (
                      <li key={s.id}>
                        {s.name} (/{s.slug})
                      </li>
                    ))}
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirm(false);
                copy.mutate();
              }}
            >
              Yes, copy
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}
