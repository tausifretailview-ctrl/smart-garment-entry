import { Check, ChevronRight, Lock } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { shopDisplayName } from "@/lib/shopShortName";
import { shopIdentityLabel } from "@/lib/shopIdentity";
import type { DispatchAppShop } from "@/lib/dispatchApp";

function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "S";
}

/**
 * Dispatch app: change shop, like the Owner app's shop switch (Tausif, 28 Dec 2026). Opened
 * from the shop name in the header or "Change shop" in the menu, for every login: the shops
 * where the Dispatch app is on can be opened; the login's other shops are listed greyed.
 */
export function DispatchShopSwitcher({
  open,
  onOpenChange,
  shops,
  otherShops = [],
  currentShopId,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shops: readonly DispatchAppShop[];
  otherShops?: readonly DispatchAppShop[];
  currentShopId: string | null | undefined;
  onPick: (shopId: string) => void;
}) {
  const sorted = [...shops].sort((a, b) => {
    if (a.id === currentShopId) return -1;
    if (b.id === currentShopId) return 1;
    return shopDisplayName(a, a.slug).localeCompare(shopDisplayName(b, b.slug));
  });
  const onlyOne = sorted.length <= 1;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[85dvh] w-full max-w-xl overflow-y-auto rounded-t-[28px] border-0 px-4 pt-3"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)" }}
        data-testid="dispatch-shop-switcher"
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200" />
        <SheetHeader className="space-y-0.5 text-left">
          <SheetTitle className="text-lg font-bold text-slate-900">Change shop</SheetTitle>
          <SheetDescription className="text-[13px] text-slate-500">Orders of the shop you pick are shown to pack and dispatch.</SheetDescription>
        </SheetHeader>
        <div className="mt-3 flex flex-col gap-2">
          {sorted.map((shop) => {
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
                  toast.success(`Now showing orders of ${name}`, { position: "top-center", duration: 2500 });
                }}
                aria-current={current ? "true" : undefined}
                className={cn(
                  "flex min-h-[60px] items-center gap-3 rounded-2xl border px-3 py-2 text-left transition-transform active:scale-[0.99]",
                  current ? "border-emerald-400 bg-emerald-50" : "border-slate-200 bg-white active:bg-slate-50",
                )}
                data-testid="dispatch-shop-option"
              >
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold",
                    current ? "bg-gradient-to-br from-emerald-600 to-emerald-800 text-white" : "bg-slate-100 text-slate-600",
                  )}
                  aria-hidden
                >
                  {initials(name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-slate-900">{name}</span>
                  <span className="block truncate text-xs text-slate-500">{current ? "Open now" : shopIdentityLabel(shop)}</span>
                </span>
                {current ? (
                  <Check className="h-5 w-5 shrink-0 text-emerald-600" aria-label="Open now" />
                ) : (
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-300" />
                )}
              </button>
            );
          })}
          {otherShops.map((shop) => {
            const name = shopDisplayName(shop, shop.slug);
            return (
              <div
                key={shop.id}
                className="flex min-h-[60px] items-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-left"
                data-testid="dispatch-shop-no-access"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-200/70 text-sm font-bold text-slate-400" aria-hidden>
                  {initials(name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-slate-500">{name}</span>
                  <span className="block truncate text-xs text-slate-400">Dispatch App Access is off here</span>
                </span>
                <Lock className="h-4 w-4 shrink-0 text-slate-400" />
              </div>
            );
          })}
        </div>
        {(onlyOne || otherShops.length > 0) && (
          <p className="mt-3 rounded-2xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-500">
            {onlyOne && otherShops.length === 0
              ? "This login has one shop. To pack for another shop, ask its owner to turn on Dispatch App Access for you in Employee Master with \"Use same login\"."
              : "To open a greyed shop, ask its owner to turn on Dispatch App Access for you in Employee Master."}
          </p>
        )}
      </SheetContent>
    </Sheet>
  );
}
