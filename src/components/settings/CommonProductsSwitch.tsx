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
import { ORG_GROUP_STOCK_QUERY_HEAD } from "@/components/settings/CommonStockSwitch";
import {
  OrgGroupProductsSqlMissing,
  describeStockSync,
  fetchOrgGroupStock,
  setOrgGroupProducts,
  shopsMissingItems,
} from "@/lib/data/orgGroupStock";

const fmt = (n: number) => n.toLocaleString("en-IN");

/**
 * Centralised settings → Common product master (SQL 231): every item in every shop of the group,
 * prices and details kept the same, but each shop keeps its own stock qty. Saved at once, apart
 * from the card's Save button. Off by default; only an admin of the main shop can change it.
 */
export function CommonProductsSwitch({ organizationId, disabled }: { organizationId: string; disabled?: boolean }) {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<"on" | "off" | null>(null);
  const [sqlMissing, setSqlMissing] = useState(false);

  // Same view as Common stock (get_org_group_stock), so both switches share one read.
  const query = useQuery({
    queryKey: [ORG_GROUP_STOCK_QUERY_HEAD, organizationId],
    enabled: !!organizationId,
    staleTime: 30_000,
    retry: false,
    queryFn: () => fetchOrgGroupStock(supabase as never, organizationId),
  });
  const info = query.data ?? null;

  const mutation = useMutation({
    mutationFn: (share: boolean) => setOrgGroupProducts(supabase as never, organizationId, share),
    onSuccess: (next, share) => {
      if (!share) toast.success("Common product master is off. New items stay in the shop that made them.");
      else toast.success(`Common product master is on. ${describeStockSync(next?.sync ?? null)} Each shop keeps its own stock.`);
      void queryClient.invalidateQueries({ queryKey: [ORG_GROUP_STOCK_QUERY_HEAD] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: Error) => {
      if (e instanceof OrgGroupProductsSqlMissing) setSqlMissing(true);
      toast.error(e.message);
    },
  });

  if (!info) return null;
  if (sqlMissing) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="common-products-sql">
        Common product master needs SQL 231 in Supabase. Run it once, then reload this page.
      </p>
    );
  }

  const busy = mutation.isPending;
  const on = info.share_products;
  const missing = on ? shopsMissingItems(info) : [];

  return (
    <div data-testid="common-products">
      <SettingsToggle
        id="org-group-share_products"
        label="Common product master (stock per shop)"
        description={
          <>
            The same products, sizes, barcodes and prices in every shop of the group. A new product or a price change in one shop is
            made in all of them. Each shop keeps its own stock.
          </>
        }
        checked={on}
        onCheckedChange={(v) => setDialog(v ? "on" : "off")}
        disabled={disabled || busy || !info.can_switch}
      >
        <div className="space-y-1 pt-1 text-xs text-slate-700" data-testid="common-products-status">
          {busy ? <p>Copying items to the shops… this can take a minute for a big product list.</p> : null}
          {on ? (
            <>
              <ul className="list-disc pl-4">
                {info.shops.map((s) => (
                  <li key={s.id}>
                    {s.name}: <b>{fmt(s.linked)}</b> common items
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
          {info.share_stock ? <p className="text-slate-500">Common stock is also on, so the shops share one stock qty too.</p> : null}
          {!info.can_switch ? <p className="text-slate-500">Only an admin of {info.main_name} can change this.</p> : null}
        </div>
      </SettingsToggle>

      <AlertDialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{dialog === "on" ? "Use one product master for all shops?" : "Switch Common product master off?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              {dialog === "on" ? (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  <li>
                    Every item of {info.main_name} is copied to the other {Math.max(0, info.shops.length - 1)} shop
                    {info.shops.length === 2 ? "" : "s"} (name, barcode, GST, prices, sizes) with stock 0.
                  </li>
                  <li>An item a shop already has (same barcode or name, size and colour) is linked and keeps its own stock.</li>
                  <li>Items only another shop has are copied to all shops, with stock 0 in the others.</li>
                  <li>From now on a new product, or a change of name, GST, barcode or price, is made in every shop. Stock is never copied.</li>
                </ul>
              ) : (
                <p className="text-sm">Each shop keeps the items it has now, but new products and price changes stay in the shop that made them.</p>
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
              {dialog === "on" ? "Yes, one product master" : "Yes, switch off"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
