import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PackageX } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { STALE_SETTINGS } from "@/lib/queryStaleTimes";
import { loadStorefrontHideOutOfStock, saveStorefrontHideOutOfStock } from "@/lib/storefrontThemeIo";

/**
 * Website → Theme: "Out of stock: remove from website". On: products with no stock in any size
 * are left out of the store; they come back by themselves when stock arrives.
 */
export function StoreOutOfStockSettings({ orgId }: { orgId?: string }) {
  const queryClient = useQueryClient();
  const key = ["website_hide_out_of_stock", orgId];
  const query = useQuery({
    queryKey: key,
    enabled: !!orgId,
    staleTime: STALE_SETTINGS,
    queryFn: () => loadStorefrontHideOutOfStock(orgId!),
  });
  const enabled = query.data === true;

  const save = useMutation({
    mutationFn: async (next: boolean) => {
      await saveStorefrontHideOutOfStock(orgId!, next);
      return next;
    },
    onSuccess: (next) => {
      queryClient.setQueryData<boolean>(key, next);
      toast.success(
        next
          ? "Out-of-stock products are removed from the website. Reload the store to see it."
          : "Out-of-stock products show on the website again, marked out of stock.",
      );
    },
    onError: (err: unknown) => toast.error(err instanceof Error ? err.message : "Could not save the setting"),
  });

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4" data-testid="store-out-of-stock-setting">
      <div className="flex max-w-2xl items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
          <PackageX className="h-[18px] w-[18px]" />
        </span>
        <div>
          <label htmlFor="store-hide-out-of-stock" className="text-sm font-semibold text-slate-900">
            Out of stock: remove from website
          </label>
          <p className="text-sm text-muted-foreground">
            On: products with stock qty 0 in every size are not shown on the store (lists, sections and search). They come
            back by themselves when stock arrives. Off: they stay on the store, marked out of stock.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-slate-600">{enabled ? "Enabled" : "Disabled"}</span>
        <Switch
          id="store-hide-out-of-stock"
          checked={enabled}
          disabled={!orgId || !query.isSuccess || save.isPending}
          onCheckedChange={(next) => save.mutate(next)}
          aria-label="Out of stock: remove from website"
        />
      </div>
    </div>
  );
}
