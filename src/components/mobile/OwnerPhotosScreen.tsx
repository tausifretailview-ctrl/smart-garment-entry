import { useOrganization } from "@/contexts/OrganizationContext";
import { MobileHubHeader } from "@/components/mobile/MobileHubHeader";
import { PhonePhotoUpload } from "@/components/mobile/PhonePhotoUpload";

/** Owner phone app → Product photos: take or pick product photos on the phone (Dec 2026). */
export function OwnerPhotosScreen() {
  const { currentOrganization } = useOrganization();
  return (
    <div className="h-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-muted/30 pb-24" data-testid="owner-photos">
      <MobileHubHeader title="Product photos" subtitle="Camera or gallery · one photo for all sizes of a colour" />
      {currentOrganization?.id ? <PhonePhotoUpload orgId={currentOrganization.id} accent="blue" /> : null}
    </div>
  );
}
