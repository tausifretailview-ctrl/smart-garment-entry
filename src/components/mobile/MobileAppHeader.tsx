import { LayoutGrid } from "lucide-react";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useHideMobileAppHeader } from "@/hooks/useMobileChrome";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { cn } from "@/lib/utils";
import { useMobileUiTheme } from "@/hooks/useMobileUiTheme";
import { OwnerNotificationsButton } from "@/components/OwnerNotificationsButton";
import { ShopChatButton } from "@/components/shop-chat/ShopChatButton";
import { shopDisplayName } from "@/lib/shopShortName";
import { OwnerShopName } from "@/components/mobile/OwnerShopSwitcher";

interface MobileAppHeaderProps {
  title?: string;
  className?: string;
}

/**
 * Native-style top bar on mobile: org name + shortcuts to full menu (no sidebar drawer).
 */
export function MobileAppHeader({ title, className }: MobileAppHeaderProps) {
  const { currentOrganization } = useOrganization();
  const hide = useHideMobileAppHeader();
  const theme = useMobileUiTheme();
  const { orgNavigate } = useOrgNavigation();

  if (hide) return null;

  const label = title?.trim() || shopDisplayName(currentOrganization, "EzzyERP");

  return (
    <header
      className={cn(
        "lg:hidden sticky top-0 z-30 shrink-0",
        "text-primary-foreground safe-area-pt",
        // App look: the same blue gradient band as Home, POS and Purchase.
        theme === "premium" ? "ez-shell shadow-md" : "bg-primary border-b border-primary-foreground/10 shadow-sm",
        className,
      )}
    >
      <div className="flex items-center gap-2 h-12 px-3 max-w-lg mx-auto w-full">
        <button
          type="button"
          onClick={() => orgNavigate("/mobile-more")}
          className={cn(
            "h-11 w-11 min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center",
            "text-primary-foreground hover:bg-primary-foreground/15",
            "touch-manipulation active:scale-95",
          )}
          aria-label="Open menu"
        >
          <LayoutGrid className="h-5 w-5" />
        </button>
        <div className="flex-1 min-w-0 text-center">
          <p className="text-sm font-semibold truncate leading-tight">
            {/* The shop name is the shop switch for a login with two or more shops. */}
            {title?.trim() ? label : <OwnerShopName label={label} className="align-bottom" />}
          </p>
          {title && currentOrganization?.name && (
            <p className="text-[10px] opacity-80 truncate">{shopDisplayName(currentOrganization)}</p>
          )}
        </div>
        <div className="min-w-[44px] shrink-0 flex items-center">
          <ShopChatButton
            className="h-11 w-11 min-h-[44px] min-w-[44px] rounded-xl text-primary-foreground hover:bg-primary-foreground/15 active:scale-95"
            iconClassName="h-5 w-5"
            badgeClassName="top-1 right-1"
          />
          <OwnerNotificationsButton
            className="h-11 w-11 min-h-[44px] min-w-[44px] rounded-xl text-primary-foreground hover:bg-primary-foreground/15 active:scale-95"
            iconClassName="h-5 w-5"
            badgeClassName="top-1 right-1"
          />
        </div>
      </div>
    </header>
  );
}
