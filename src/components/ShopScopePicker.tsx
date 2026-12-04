import { Store } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ALL_SHOPS, THIS_SHOP } from "@/lib/data/shopScope";
import type { ShopScopeState } from "@/hooks/useShopScope";
import { cn } from "@/lib/utils";

/** "Shop: This shop / All shops / <one shop>" for an owner with several shops; nothing otherwise. */
export function ShopScopePicker({ state, className }: { state: ShopScopeState; className?: string }) {
  if (!state.multiShop) return null;
  const current = state.shops[0];
  return (
    <div
      className={cn(
        "flex h-9 items-center gap-1.5 rounded-md border px-2.5 shadow-sm",
        state.isCrossShop ? "border-violet-300 bg-violet-50" : "border-slate-200 bg-slate-50",
        className,
      )}
      title="Show this shop's figures, or the figures of all your shops added up"
    >
      <Store className={cn("h-4 w-4 shrink-0", state.isCrossShop ? "text-violet-700" : "text-muted-foreground")} />
      <Select value={state.scope} onValueChange={state.setScope}>
        <SelectTrigger
          className="h-8 w-[9.5rem] border-0 bg-transparent px-1 text-sm font-medium shadow-none"
          data-testid="shop-scope-picker"
          aria-label="Shop"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="border-border bg-popover">
          <SelectItem value={THIS_SHOP}>
            This shop{current ? ` (${current.name}${state.headOffice ? ", no bills" : ""})` : ""}
          </SelectItem>
          <SelectItem value={ALL_SHOPS}>All shops ({state.shops.length})</SelectItem>
          {state.shops.slice(1).map((s) => (
            <SelectItem key={s.id} value={s.id}>
              {s.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
