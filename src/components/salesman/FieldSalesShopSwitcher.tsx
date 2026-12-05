import { Check, Store } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { shopDisplayName } from "@/lib/shopShortName";
import { shopIdentityLabel } from "@/lib/shopIdentity";
import type { FieldSalesShop } from "@/lib/fieldSalesShops";

/** Field Sales: pick the shop to book orders for (a salesman of two or more shops). */
export function FieldSalesShopSwitcher({
  open,
  onOpenChange,
  shops,
  currentShopId,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shops: readonly FieldSalesShop[];
  currentShopId: string | null | undefined;
  onPick: (shopId: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-2xl px-3 pb-6" data-testid="fs-shop-switcher">
        <SheetHeader className="px-1 text-left">
          <SheetTitle>Switch shop</SheetTitle>
          <SheetDescription>New orders are booked in the shop you pick.</SheetDescription>
        </SheetHeader>
        <div className="mt-3 flex flex-col gap-2">
          {shops.map((shop) => {
            const current = shop.id === currentShopId;
            const name = shopDisplayName(shop, shop.slug);
            return (
              <button
                key={shop.id}
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  if (current) return;
                  onPick(shop.id);
                  // At the top: a toast at the bottom covers the New Order button.
                  toast.success(`Now booking orders for ${name}`, { position: "top-center", duration: 2500 });
                }}
                aria-current={current ? "true" : undefined}
                className={cn(
                  "flex min-h-14 items-center gap-3 rounded-xl border px-3 py-2 text-left active:scale-[0.99]",
                  current ? "border-orange-400 bg-orange-50" : "border-slate-200 bg-white active:bg-slate-50",
                )}
                data-testid="fs-shop-option"
              >
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                    current ? "bg-orange-500 text-white" : "bg-slate-100 text-slate-600",
                  )}
                >
                  <Store className="h-4.5 w-4.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-slate-900">{name}</span>
                  <span className="block truncate text-xs text-slate-500">{shopIdentityLabel(shop)}</span>
                </span>
                {current ? <Check className="h-5 w-5 shrink-0 text-orange-600" aria-label="Open now" /> : null}
              </button>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}
