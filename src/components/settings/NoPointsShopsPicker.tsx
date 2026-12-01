import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { fetchOrgSettingsRow, mergeOrgSaleSettings } from "@/lib/data/orgSettingsRow";
import {
  describeNoPointsShops,
  fetchShopPointsStates,
  setShopEarnsNoPoints,
  type NoPointsShop,
} from "@/lib/data/noPointsShops";

export const NO_POINTS_SHOPS_QUERY_HEAD = "org-group-no-points-shops";

/**
 * Centralised settings → Shops that give no points. Saved at once (each tick writes that shop's
 * own setting), apart from the card's Save button.
 */
export function NoPointsShopsPicker({ shops, disabled }: { shops: ReadonlyArray<NoPointsShop>; disabled?: boolean }) {
  const queryClient = useQueryClient();
  const ids = shops.map((s) => s.id).join(",");

  const query = useQuery({
    queryKey: [NO_POINTS_SHOPS_QUERY_HEAD, ids],
    enabled: shops.length > 0,
    staleTime: 30_000,
    queryFn: () => fetchShopPointsStates((orgId) => fetchOrgSettingsRow(orgId), shops),
  });
  const states = query.data ?? [];

  const mutation = useMutation({
    mutationFn: async ({ shop, noPoints }: { shop: NoPointsShop; noPoints: boolean }) => {
      await setShopEarnsNoPoints(mergeOrgSaleSettings, shop.id, noPoints);
      return { shop, noPoints };
    },
    onSuccess: ({ shop, noPoints }) => {
      toast.success(
        noPoints
          ? `${shop.name} gives no points from now on. Points can still be used there.`
          : `${shop.name} gives points again.`,
      );
      void queryClient.invalidateQueries({ queryKey: [NO_POINTS_SHOPS_QUERY_HEAD] });
      void queryClient.invalidateQueries({ queryKey: ["org-settings"] });
    },
    onError: (e: Error, { shop }) => toast.error(`${shop.name}: ${e.message}`),
  });

  if (shops.length === 0 || query.isLoading) return null;

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2" data-testid="no-points-shops">
      <div>
        <p className="text-[13px] font-semibold text-slate-700">Shops that give no points</p>
        <p className="text-xs text-slate-500">
          Bills of a ticked shop earn no points. Customers can still use their points there. Saved as soon as you tick;
          billing screens already open in that shop follow after a reload.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {states.map((s) => (
          <label
            key={s.id}
            className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${
              s.unreadable ? "cursor-not-allowed opacity-60" : "cursor-pointer"
            } ${s.noPoints ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 bg-white text-slate-700"}`}
          >
            <Checkbox
              checked={s.noPoints}
              disabled={disabled || mutation.isPending || s.unreadable}
              onCheckedChange={(v) => mutation.mutate({ shop: { id: s.id, name: s.name }, noPoints: v === true })}
              aria-label={`${s.name} gives no points`}
            />
            <span className="font-medium">{s.name}</span>
            {s.unreadable ? (
              <span className="text-[11px] text-slate-500">not admin there</span>
            ) : !s.pointsOn ? (
              <span className="text-[11px] text-slate-500">points off</span>
            ) : null}
          </label>
        ))}
      </div>
      <p className="text-xs font-medium text-slate-700" data-testid="no-points-shops-status">
        {describeNoPointsShops(states)}
      </p>
    </div>
  );
}
