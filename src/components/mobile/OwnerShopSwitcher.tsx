import { useState } from "react";
import { Check, ChevronDown, Store } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useOrganizationSwitcher } from "@/hooks/useOrganizationSwitcher";
import { shopDisplayName } from "@/lib/shopShortName";
import { shopIdentityLabel } from "@/lib/shopIdentity";

/**
 * Owner phone app: switch shop (Dec 2026). A login that belongs to two or more shops had no
 * way to change shop on the phone — the desktop title-bar picker is hidden at phone width.
 * The sheet lists the login's shops; picking one opens that shop's phone Home (the switch
 * clears the previous shop's cached screens, see OrganizationContext.switchOrganization).
 */
export function useOwnerShopSwitch() {
  const { currentOrganization, organizations, handleSwitchOrganization } = useOrganizationSwitcher();
  const [open, setOpen] = useState(false);
  return {
    /** Only a login in two or more shops can switch. */
    canSwitch: organizations.length > 1,
    open,
    setOpen,
    currentOrganization,
    organizations,
    handleSwitchOrganization,
  };
}

type Switch = ReturnType<typeof useOwnerShopSwitch>;

export function OwnerShopSwitcherSheet({ shopSwitch }: { shopSwitch: Switch }) {
  const { open, setOpen, organizations, currentOrganization, handleSwitchOrganization, canSwitch } = shopSwitch;
  if (!canSwitch) return null;
  const shops = [...organizations].sort((a, b) => shopDisplayName(a, a.slug).localeCompare(shopDisplayName(b, b.slug)));
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="bottom"
        className="max-h-[80dvh] overflow-y-auto rounded-t-2xl px-3 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]"
        data-testid="owner-shop-switcher"
      >
        <SheetHeader className="px-1 text-left">
          <SheetTitle>Switch shop</SheetTitle>
          <SheetDescription>Pick the shop to open. Bills and reports are shown for that shop.</SheetDescription>
        </SheetHeader>
        <div className="mt-3 flex flex-col gap-2">
          {shops.map((shop) => {
            const current = shop.id === currentOrganization?.id;
            const name = shopDisplayName(shop, shop.slug);
            return (
              <button
                key={shop.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  if (current) return;
                  handleSwitchOrganization(shop);
                  toast.success(`Now in ${name}`, { position: "top-center", duration: 2500 });
                }}
                aria-current={current ? "true" : undefined}
                className={cn(
                  "flex min-h-14 items-center gap-3 rounded-xl border px-3 py-2 text-left active:scale-[0.99]",
                  current ? "border-primary/50 bg-primary/5" : "border-border bg-card active:bg-muted",
                )}
                data-testid="owner-shop-option"
              >
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                    current ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  <Store className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-foreground">{name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{shopIdentityLabel(shop)}</span>
                </span>
                {current ? <Check className="h-5 w-5 shrink-0 text-primary" aria-label="Open now" /> : null}
              </button>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * The shop name as a button (with a small arrow) when the login has more than one shop;
 * plain text otherwise. `className` styles the text in both cases.
 */
export function OwnerShopName({ label, className }: { label: string; className?: string }) {
  const shopSwitch = useOwnerShopSwitch();
  if (!shopSwitch.canSwitch) return <span className={className}>{label}</span>;
  return (
    <>
      <button
        type="button"
        onClick={() => shopSwitch.setOpen(true)}
        className={cn("inline-flex max-w-full items-center gap-1 rounded-md active:opacity-70 touch-manipulation", className)}
        aria-label={`${label}. Switch shop`}
        data-testid="owner-shop-switch-button"
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-80" />
      </button>
      <OwnerShopSwitcherSheet shopSwitch={shopSwitch} />
    </>
  );
}
