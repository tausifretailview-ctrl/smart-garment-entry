import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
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
  OrgGroupStockSqlMissing,
  describeStockSync,
  fetchOrgGroupStock,
  setOrgGroupStock,
  shopsMissingItems,
} from "@/lib/data/orgGroupStock";

export const ORG_GROUP_STOCK_QUERY_HEAD = "org-group-stock";

const fmt = (n: number) => n.toLocaleString("en-IN");

/**
 * Centralised settings → Common stock (SQL 213): every item in every shop of the group, one stock
 * for all of them. Saved at once, apart from the card's Save button. Off by default; only an admin
 * of the main shop can change it.
 */
export function CommonStockSwitch({ organizationId, disabled }: { organizationId: string; disabled?: boolean }) {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<"on" | "off" | null>(null);

  const query = useQuery({
    queryKey: [ORG_GROUP_STOCK_QUERY_HEAD, organizationId],
    enabled: !!organizationId,
    staleTime: 30_000,
    retry: false,
    queryFn: () => fetchOrgGroupStock(supabase as never, organizationId),
  });
  const info = query.data ?? null;

  const mutation = useMutation({
    mutationFn: (share: boolean) => setOrgGroupStock(supabase as never, organizationId, share),
    onSuccess: (next, share) => {
      if (!share) toast.success("Common stock is off. Each shop keeps its own stock from now on.");
      else toast.success(`Common stock is on. ${describeStockSync(next?.sync ?? null)}`);
      void queryClient.invalidateQueries({ queryKey: [ORG_GROUP_STOCK_QUERY_HEAD] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (query.error instanceof OrgGroupStockSqlMissing) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="common-stock-sql">
        One stock for all shops needs SQL 213 in Supabase. Run it once, then reload this page.
      </p>
    );
  }
  if (!info) return null;

  const busy = mutation.isPending;
  const missing = info.share_stock ? shopsMissingItems(info) : [];

  return (
    <div data-testid="common-stock">
      <SettingsToggle
        id="org-group-share_stock"
        label="Common stock (all shops)"
        description={
          <>
            Buy stock in {info.main_name} and bill it from any shop of the group. Every item is in every shop, and a purchase,
            sale or return in one shop changes the stock in all of them.
          </>
        }
        checked={info.share_stock}
        onCheckedChange={(v) => setDialog(v ? "on" : "off")}
        disabled={disabled || busy || !info.can_switch}
      >
        <div className="space-y-1 pt-1 text-xs text-slate-700" data-testid="common-stock-status">
          {busy ? <p>Copying items to the shops… this can take a minute for a big product list.</p> : null}
          {info.share_stock ? (
            <>
              <ul className="list-disc pl-4">
                {info.shops.map((s) => (
                  <li key={s.id}>
                    {s.name}: <b>{fmt(s.linked)}</b> items on common stock
                    {s.items > s.linked ? ` (${fmt(s.items - s.linked)} own items not linked)` : ""}
                  </li>
                ))}
              </ul>
              {missing.length > 0 && info.can_switch ? (
                <p className="flex flex-wrap items-center gap-2 text-amber-800">
                  <span>{missing.map((s) => s.name).join(", ")} still miss some items.</span>
                  <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={disabled || busy} onClick={() => mutation.mutate(true)}>
                    Copy missing items
                  </Button>
                </p>
              ) : null}
            </>
          ) : null}
          {!info.can_switch ? <p className="text-slate-500">Only an admin of {info.main_name} can change this.</p> : null}
        </div>
      </SettingsToggle>

      <AlertDialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{dialog === "on" ? "Use one stock for all shops?" : "Switch Common stock off?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              {dialog === "on" ? (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  <li>Every item of {info.main_name} is copied to the other {Math.max(0, info.shops.length - 1)} shops (name, barcode, GST, prices, sizes).</li>
                  <li>
                    An item a shop already has gets {info.main_name}&apos;s stock qty. Items only another shop has are copied to all shops with that
                    shop&apos;s qty.
                  </li>
                  <li>From now on a purchase, sale or return in any shop changes the stock in every shop, and new items are added to all shops.</li>
                  <li>Reset stock from transactions is not available while this is on.</li>
                </ul>
              ) : (
                <p className="text-sm">
                  Each shop keeps the items and stock qty it has now, but a sale in one shop no longer changes the stock of the others.
                </p>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const share = dialog === "on";
                setDialog(null);
                mutation.mutate(share);
              }}
            >
              {dialog === "on" ? "Yes, one stock" : "Yes, switch off"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
