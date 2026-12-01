import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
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
import { SettingsToggle } from "@/components/settings/settingsLayout";
import {
  OrgGroupWhatsAppSqlMissing,
  describeMainLogin,
  fetchOrgGroupWhatsApp,
  formatLinkedNumber,
  setOrgGroupWhatsApp,
  unlinkGroupOwnLogins,
} from "@/lib/data/orgGroupWhatsApp";

export const ORG_GROUP_WHATSAPP_QUERY_HEAD = "org-group-whatsapp";

/**
 * Centralised settings → Common WhatsApp: one WhatsApp login (the main shop's) for every shop of
 * the group. Saved at once, apart from the card's Save button, because switching it on also
 * unlinks the other shops' own logins on the WhatsApp server.
 */
export function CommonWhatsAppSwitch({ organizationId, disabled }: { organizationId: string; disabled?: boolean }) {
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<"on" | "off" | null>(null);

  const query = useQuery({
    queryKey: [ORG_GROUP_WHATSAPP_QUERY_HEAD, organizationId],
    enabled: !!organizationId,
    staleTime: 30_000,
    retry: false,
    queryFn: () => fetchOrgGroupWhatsApp(supabase as never, organizationId),
  });
  const info = query.data ?? null;

  const mutation = useMutation({
    mutationFn: async (share: boolean) => {
      const invoke = (n: string, o: { body: Record<string, unknown> }) => supabase.functions.invoke(n, o);
      if (share && info) {
        // Before anything is changed: is the WhatsApp server function updated for one common login?
        // (While the switch is off this unlinks nothing.) With an older function the shops would be
        // shown as linked while their messages still went to their own, unlinked, logins.
        if ((await unlinkGroupOwnLogins(invoke, info.main_organization_id)) === null) {
          throw new Error(
            "The WhatsApp server is not updated for Common WhatsApp yet (or cannot be reached). Nothing was changed. Try again after the update.",
          );
        }
      }
      const next = await setOrgGroupWhatsApp(supabase as never, organizationId, share);
      const left = share && next ? await unlinkGroupOwnLogins(invoke, next.main_organization_id) : 0;
      return { share, left };
    },
    onSuccess: ({ share, left }) => {
      if (!share) {
        toast.success("Common WhatsApp is off. Each shop links its own WhatsApp again.");
      } else if (left === 0) {
        toast.success("Common WhatsApp is on. Every shop now sends from the main shop's WhatsApp.");
      } else {
        toast.warning("Common WhatsApp is on, but the other shops' old logins could not be unlinked.", {
          description: "On the phone: WhatsApp → Linked devices, log out the old Ezzy ERP devices and keep one.",
          duration: 15_000,
        });
      }
      void queryClient.invalidateQueries({ queryKey: [ORG_GROUP_WHATSAPP_QUERY_HEAD] });
      void queryClient.invalidateQueries({ queryKey: ["whatsapp-api-settings"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (query.error instanceof OrgGroupWhatsAppSqlMissing) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="common-whatsapp-sql">
        One WhatsApp login for all shops needs SQL 106 in Supabase. Run it once, then reload this page.
      </p>
    );
  }
  if (!info) return null;

  const number = formatLinkedNumber(info.main_number);
  const busy = mutation.isPending;
  return (
    <div data-testid="common-whatsapp">
      <SettingsToggle
        id="org-group-share_whatsapp"
        label="Common WhatsApp (one login for all shops)"
        description={
          <>
            Only {info.main_name} links WhatsApp. Every shop sends its bills and messages from that one number, so
            the other shops never scan a QR. Customer replies come to {info.main_name}.
          </>
        }
        checked={info.share_whatsapp}
        onCheckedChange={(v) => setConfirm(v ? "on" : "off")}
        disabled={disabled || busy || !info.can_switch || (!info.share_whatsapp && !info.main_on_builtin)}
      >
        <p className="pt-1 text-xs font-medium text-slate-700" data-testid="common-whatsapp-status">
          {describeMainLogin(info)}
        </p>
        {!info.can_switch ? <p className="text-xs text-slate-500">Only an admin of {info.main_name} can change this.</p> : null}
      </SettingsToggle>

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "on" ? "Use one WhatsApp login for all shops?" : "Switch Common WhatsApp off?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              {confirm === "on" ? (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  <li>
                    All {info.shops} shops send from {info.main_name}'s WhatsApp{number ? ` (${number})` : ""}.
                  </li>
                  <li>The other shops' own WhatsApp logins are unlinked now.</li>
                  <li>Customer replies come to {info.main_name}'s WhatsApp inbox.</li>
                  <li>All shops share that one number's daily sending limit.</li>
                  <li>Each shop keeps its own message templates, automatic-send switches and message history.</li>
                </ul>
              ) : (
                <p className="text-sm">
                  The other shops stop sending from {info.main_name}'s WhatsApp. Each of them must link its own WhatsApp
                  again (Settings → WhatsApp) before it can send.
                </p>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const share = confirm === "on";
                setConfirm(null);
                mutation.mutate(share);
              }}
            >
              {confirm === "on" ? "Yes, one login for all" : "Yes, switch off"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
