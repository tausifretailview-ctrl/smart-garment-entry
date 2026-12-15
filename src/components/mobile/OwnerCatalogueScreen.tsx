import { useState } from "react";
import { Camera, SlidersHorizontal } from "lucide-react";
import { MobileHubHeader } from "@/components/mobile/MobileHubHeader";
import { PhoneCatalogueBody } from "@/components/catalogue/PhoneCatalogueBody";
import { useMobileUiTheme } from "@/hooks/useMobileUiTheme";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useCanEditProductPhotos } from "@/hooks/useCatalogueRights";
import { cn } from "@/lib/utils";

/** Height of the phone app's bottom tab bar (OwnerBottomNav: h-[4.25rem] + safe-area-pb). */
const BOTTOM_NAV = "calc(4.25rem + env(safe-area-inset-bottom, 0px))";

/**
 * Owner / staff phone app → Product Catalogue (Dec 2026): pick products and send the customer
 * the catalogue PDF on WhatsApp, right after taking photos on the same phone. Same screen as
 * Field Sales → Catalogue and the same PDF as Reports → Product Catalogue. Who sees it: User
 * Rights → Product Catalogue (follows Stock Report until it is saved).
 */
export function OwnerCatalogueScreen() {
  const premium = useMobileUiTheme() === "premium";
  const { orgNavigate } = useOrgNavigation();
  const canEditPhotos = useCanEditProductPhotos();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const pill = cn(
    "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold",
    premium ? "border-white/40 text-white active:bg-white/20" : "border-border text-foreground active:bg-muted",
  );

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-y-auto overflow-x-hidden overscroll-contain bg-slate-50"
      data-testid="owner-catalogue"
    >
      <MobileHubHeader
        title="Product Catalogue"
        subtitle="Photos, sizes and prices as a PDF"
        right={
          <div className="flex gap-1.5">
            {canEditPhotos ? (
              <button
                type="button"
                onClick={() => orgNavigate("/owner-photos")}
                className={cn(pill, "w-9 justify-center px-0")}
                aria-label="Take product photos"
                title="Product photos"
                data-testid="owner-catalogue-photos"
              >
                <Camera className="h-4 w-4" />
              </button>
            ) : null}
            <button type="button" onClick={() => setOptionsOpen(true)} className={pill} data-testid="fs-catalogue-options">
              <SlidersHorizontal className="h-4 w-4" />
              Options
            </button>
          </div>
        }
      />
      <PhoneCatalogueBody
        optionsOpen={optionsOpen}
        onOptionsOpenChange={setOptionsOpen}
        sendBarStyle={{ bottom: BOTTOM_NAV, paddingBottom: 10 }}
      />
      {/* Room under the PDF / WhatsApp bar for the tab bar, so the last cards can scroll clear. */}
      <div aria-hidden style={{ height: BOTTOM_NAV }} className="shrink-0" />
    </div>
  );
}
