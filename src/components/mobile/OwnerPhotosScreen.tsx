import { BookImage } from "lucide-react";
import { useOrganization } from "@/contexts/OrganizationContext";
import { MobileHubHeader } from "@/components/mobile/MobileHubHeader";
import { PhonePhotoUpload } from "@/components/mobile/PhonePhotoUpload";
import { useCanUseCatalogue } from "@/hooks/useCatalogueRights";
import { useMobileUiTheme } from "@/hooks/useMobileUiTheme";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { cn } from "@/lib/utils";

/**
 * Owner phone app → Product photos: take or pick product photos on the phone (Dec 2026).
 * "Catalogue" goes straight on to send those products as a catalogue PDF.
 */
export function OwnerPhotosScreen() {
  const { currentOrganization } = useOrganization();
  const premium = useMobileUiTheme() === "premium";
  const { orgNavigate } = useOrgNavigation();
  const canCatalogue = useCanUseCatalogue();
  return (
    <div className="h-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-muted/30 pb-24" data-testid="owner-photos">
      <MobileHubHeader
        title="Product photos"
        subtitle="Camera or gallery · one photo for all sizes of a colour"
        right={
          canCatalogue ? (
            <button
              type="button"
              onClick={() => orgNavigate("/owner-catalogue")}
              className={cn(
                "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold",
                premium ? "border-white/40 text-white active:bg-white/20" : "border-border text-foreground active:bg-muted",
              )}
              data-testid="owner-photos-catalogue"
            >
              <BookImage className="h-4 w-4" />
              Catalogue
            </button>
          ) : null
        }
      />
      {currentOrganization?.id ? <PhonePhotoUpload orgId={currentOrganization.id} accent="blue" /> : null}
    </div>
  );
}
